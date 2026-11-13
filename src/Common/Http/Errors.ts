// C# 예외 타입 대응
// BadHttpRequestException / InvalidOperationException / UnauthorizedAccessException

export class BadHttpRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadHttpRequestError";
  }
}

// 입력값 검증 실패 (필드별 오류 목록 포함) → 400 { message, errors }
export class ValidationError extends BadHttpRequestError {
  constructor(public readonly errors: Record<string, string[]>) {
    super(Object.values(errors)[0]?.[0] ?? "입력값이 올바르지 않습니다.");
    this.name = "ValidationError";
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

// 로그인은 했지만 권한이 없는 대상 (예: 남이 쓴 한줄평 수정/삭제) → 403
export class ForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenError";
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
