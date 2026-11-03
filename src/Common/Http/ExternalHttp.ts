import { ExternalServiceError } from "./Errors";

// 외부 API 호출 공통 처리: 요청별 타임아웃 + 일시적 오류 재시도
// - 재시도 대상: 네트워크 오류, 타임아웃, 429, 5xx
// - 그 외 4xx는 요청 자체가 잘못된 것이므로 바로 실패
// - 모두 실패하면 ExternalServiceError (타임아웃이면 504, 나머지 502)

export interface RetryOptions {
  timeoutMs: number;      // 요청 1회당 제한 시간
  maxAttempts: number;    // 첫 시도 포함 총 시도 횟수
  baseDelayMs: number;    // 재시도 대기 시간 기준 (시도마다 2배 + 무작위)
  maxDelayMs: number;     // 재시도 대기 시간 상한 (Retry-After 포함)
}

export const DEFAULT_RETRY_OPTIONS: RetryOptions = {
  timeoutMs: 3000,
  maxAttempts: 3,
  baseDelayMs: 300,
  maxDelayMs: 2000,
};

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

class RetryableFailure extends Error {
  constructor(message: string, readonly timedOut: boolean, readonly retryAfterMs?: number) {
    super(message);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Retry-After 헤더: 초 단위 숫자 또는 HTTP 날짜
function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

function backoff(attempt: number, options: RetryOptions): number {
  const exp = options.baseDelayMs * 2 ** (attempt - 1);
  return Math.min(options.maxDelayMs, exp + Math.random() * options.baseDelayMs);
}

async function attemptOnce(serviceName: string, url: string, init: RequestInit, timeoutMs: number): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new RetryableFailure(timedOut ? `응답 시간 초과 (${timeoutMs}ms)` : `연결 실패: ${String(err)}`, timedOut);
  }

  if (!response.ok) {
    // 실패 응답 본문은 쓰지 않으므로 버려서 연결을 바로 반환
    await response.body?.cancel().catch(() => {});
    if (RETRYABLE_STATUS.has(response.status))
      throw new RetryableFailure(`HTTP ${response.status}`, false, parseRetryAfter(response.headers.get("retry-after")));
    throw new ExternalServiceError(`${serviceName} 요청이 거부되었습니다. (HTTP ${response.status})`);
  }

  try {
    return await response.text();
  } catch (err) {
    // 본문을 받는 도중 타임아웃/연결 끊김
    const timedOut = err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new RetryableFailure(timedOut ? `응답 시간 초과 (${timeoutMs}ms)` : `응답 수신 실패: ${String(err)}`, timedOut);
  }
}

// 응답 본문 문자열 반환. serviceName은 로그와 오류 메시지에 사용
export async function fetchTextWithRetry(
  serviceName: string,
  url: string,
  init: RequestInit = {},
  options: RetryOptions = DEFAULT_RETRY_OPTIONS
): Promise<string> {
  let last: RetryableFailure | undefined;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt++) {
    try {
      return await attemptOnce(serviceName, url, init, options.timeoutMs);
    } catch (err) {
      if (!(err instanceof RetryableFailure)) throw err;
      last = err;
      if (attempt === options.maxAttempts) break;

      const delay = Math.min(options.maxDelayMs, err.retryAfterMs ?? backoff(attempt, options));
      console.warn(`[${serviceName}] ${err.message} → ${Math.round(delay)}ms 후 재시도 (${attempt + 1}/${options.maxAttempts})`);
      await sleep(delay);
    }
  }

  console.error(`[${serviceName}] ${options.maxAttempts}회 시도 모두 실패: ${last?.message}`);
  throw last?.timedOut
    ? new ExternalServiceError(`${serviceName} 응답이 지연되고 있습니다. 잠시 후 다시 시도해주세요.`, 504)
    : new ExternalServiceError(`${serviceName}에 일시적인 문제가 있습니다. 잠시 후 다시 시도해주세요.`, 502);
}

// JSON 응답 파싱까지 처리 (파싱 실패는 재시도하지 않고 502)
export async function fetchJsonWithRetry<T>(
  serviceName: string,
  url: string,
  init: RequestInit = {},
  options: RetryOptions = DEFAULT_RETRY_OPTIONS
): Promise<T> {
  const text = await fetchTextWithRetry(serviceName, url, init, options);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ExternalServiceError(`${serviceName} 응답을 해석할 수 없습니다.`);
  }
}
