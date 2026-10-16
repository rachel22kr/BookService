import { NextFunction, Request, Response } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { UnauthorizedAccessError } from "./Errors";

// JwtBearer 인증 + [Authorize] 대체

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

// C# Encoding.ASCII.GetBytes와 동일하게 ASCII 범위 밖 문자는 '?'로 변환
export function asciiBytes(text: string): Buffer {
  return Buffer.from(Array.from(text, (c) => (c.charCodeAt(0) < 0x80 ? c.charCodeAt(0) : 0x3f)));
}

export function createAuthentication(jwtKey: string) {
  const key = asciiBytes(jwtKey);

  // app.UseAuthentication(): 토큰이 있으면 검증해서 req.user에 담아둠
  const authenticate = (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (header && /^bearer /i.test(header)) {
      const token = header.slice(7).trim();
      try {
        const payload = jwt.verify(token, key, {
          algorithms: ["HS256", "HS384", "HS512"],
          clockTolerance: 300, // .NET ClockSkew 기본값 5분
        });
        // ValidateLifetime: exp 필수
        if (typeof payload === "object" && typeof payload.exp === "number") {
          req.user = payload;
        }
      } catch {
        // 검증 실패 → 익명 사용자
      }
    }
    next();
  };

  // [Authorize]: 인증 안 된 요청은 401
  const authorize = (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.setHeader("WWW-Authenticate", "Bearer");
      return res.status(401).end();
    }
    next();
  };

  return { authenticate, authorize };
}

// 컨트롤러 공통: 토큰의 "sub" 클레임에서 사용자 ID 추출
export function getUserId(req: Request): number {
  const sub = req.user?.sub ?? req.user?.nameid;
  if (sub === undefined || sub === null)
    throw new UnauthorizedAccessError("인증 토큰에 사용자 정보가 없습니다.");
  const id = Number(sub);
  if (!Number.isInteger(id))
    throw new Error(`The input string '${sub}' was not in a correct format.`);
  return id;
}
