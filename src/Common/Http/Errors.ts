// C# 예외 타입 대응
// BadHttpRequestException / InvalidOperationException / UnauthorizedAccessException

export class BadHttpRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadHttpRequestError";
  }
}

export class InvalidOperationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidOperationError";
  }
}

export class UnauthorizedAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnauthorizedAccessError";
  }
}

export class TooManyRequestsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TooManyRequestsError";
  }
}

// 외부 API(도서 검색 등) 호출 실패 → 502, 응답 지연 → 504
export class ExternalServiceError extends Error {
  constructor(message: string, public readonly status: 502 | 504 = 502) {
    super(message);
    this.name = "ExternalServiceError";
  }
}

export function errorMessage(ex: unknown): string {
  return ex instanceof Error ? ex.message : String(ex);
}
