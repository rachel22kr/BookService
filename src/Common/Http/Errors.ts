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

export function errorMessage(ex: unknown): string {
  return ex instanceof Error ? ex.message : String(ex);
}
