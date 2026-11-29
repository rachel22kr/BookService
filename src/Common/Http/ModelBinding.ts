import { NextFunction, Request, Response } from "express";
import { randomBytes } from "crypto";

// ASP.NET Core [ApiController] 모델 바인딩/검증 대체
// - 요청 키는 대소문자 구분 없이 매칭 (System.Text.Json Web 기본값)
// - int 필드는 숫자 또는 숫자 문자열 허용
// - nullable 아닌 string 필드는 필수 (빈 문자열/공백 불가)
// - 실패 시 ValidationProblemDetails 형식으로 400 응답

export type FieldType = "int" | "string" | "string?" | "boolean?";
export type Schema = Record<string, FieldType>;
type BodySchema = Record<string, FieldType | "int?">;

type Errors = Record<string, string[]>;

export class ModelBindingError extends Error {
  constructor(public readonly errors: Errors, public readonly status = 400) {
    super("One or more validation errors occurred.");
  }
}

const INT_MIN = -2147483648;
const INT_MAX = 2147483647;

function findKey(source: Record<string, unknown>, name: string): string | undefined {
  const lower = name.toLowerCase();
  return Object.keys(source).find((k) => k.toLowerCase() === lower);
}

function toInt(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value)) {
    return value >= INT_MIN && value <= INT_MAX ? value : undefined;
  }
  if (typeof value === "string" && /^\s*[-+]?\d+\s*$/.test(value)) {
    const n = Number(value);
    return n >= INT_MIN && n <= INT_MAX ? n : undefined;
  }
  return undefined;
}

function pascal(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// JSON 본문 바인딩 (DTO 기본값은 defaults로 전달)
export function bindBody<T>(req: Request, schema: BodySchema, defaults: T): T {
  if (!req.is("application/json")) {
    throw new ModelBindingError({}, 415);
  }
  const body = req.body;
  if (body === undefined || body === null || req.headers["content-length"] === "0") {
    throw new ModelBindingError({ "": ["A non-empty request body is required."] });
  }
  if (typeof body !== "object" || Array.isArray(body)) {
    throw new ModelBindingError({ $: ["The JSON value could not be converted."] });
  }

  const result: Record<string, unknown> = { ...(defaults as Record<string, unknown>) };
  const errors: Errors = {};

  for (const [field, type] of Object.entries(schema)) {
    const key = findKey(body, field);
    if (key !== undefined) {
      const raw = body[key];
      if (type === "int" || type === "int?") {
        if (raw === null && type === "int?") {
          result[field] = null;
          continue;
        }
        const n = toInt(raw);
        if (n === undefined) {
          errors[`$.${field}`] = [`The JSON value could not be converted to System.Int32. Path: $.${field}`];
          continue;
        }
        result[field] = n;
      } else if (type === "boolean?") {
        if (typeof raw === "boolean") result[field] = raw;
        else errors[`$.${field}`] = ["A boolean value is required."];
      } else if (raw === null || typeof raw === "string") {
        result[field] = raw;
      } else {
        errors[`$.${field}`] = [`The JSON value could not be converted to System.String. Path: $.${field}`];
        continue;
      }
    }
    if (type === "string") {
      const v = result[field];
      if (typeof v !== "string" || v.trim() === "") {
        errors[pascal(field)] = [`The ${pascal(field)} field is required.`];
      }
    }
  }

  if (Object.keys(errors).length > 0) throw new ModelBindingError(errors);
  return result as T;
}

// 쿼리스트링 바인딩 ([FromQuery])
export function bindQuery<T>(req: Request, schema: Schema, defaults: T): T {
  const query = req.query as Record<string, unknown>;
  const result: Record<string, unknown> = { ...(defaults as Record<string, unknown>) };
  const errors: Errors = {};

  for (const [field, type] of Object.entries(schema)) {
    const key = findKey(query, field);
    let raw = key !== undefined ? query[key] : undefined;
    if (Array.isArray(raw)) raw = raw.join(",");

    if (type === "string" && (raw === undefined || String(raw).trim() === "")) {
      errors[field] = [`The ${field} field is required.`];
    } else if (raw !== undefined && raw !== "") {
      if (type === "int") {
        const n = toInt(raw);
        if (n === undefined) {
          errors[pascal(field)] = [`The value '${raw}' is not valid for ${pascal(field)}.`];
          continue;
        }
        result[field] = n;
      } else {
        result[field] = String(raw);
      }
    }
  }

  if (Object.keys(errors).length > 0) throw new ModelBindingError(errors);
  return result as T;
}

// 바인딩 실패 → ProblemDetails 응답
export function sendProblem(res: Response, err: ModelBindingError) {
  const traceId = `00-${randomBytes(16).toString("hex")}-${randomBytes(8).toString("hex")}-00`;
  if (err.status === 415) {
    return res.status(415).type("application/problem+json").json({
      type: "https://tools.ietf.org/html/rfc9110#section-15.5.16",
      title: "Unsupported Media Type",
      status: 415,
      traceId,
    });
  }
  return res.status(400).type("application/problem+json").json({
    type: "https://tools.ietf.org/html/rfc9110#section-15.5.1",
    title: "One or more validation errors occurred.",
    status: 400,
    errors: err.errors,
    traceId,
  });
}

// 컨트롤러 액션 래퍼: 바인딩 에러는 ProblemDetails, 나머지는 express 기본 처리
export function action(
  handler: (req: Request, res: Response) => Promise<unknown>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    handler(req, res).catch((err) => {
      if (err instanceof ModelBindingError) return sendProblem(res, err);
      next(err);
    });
  };
}
