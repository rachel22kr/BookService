import { Request, Response, Router } from "express";
import { action, bindBody } from "../../Common/Http/ModelBinding";
import { UnauthorizedAccessError, errorMessage } from "../../Common/Http/Errors";
import { OAuthExchangeDto, OAuthExchangeDtoDefaults, OAuthExchangeDtoSchema } from "../Dtos/Auth/OAuthExchangeDto";
import { IAuthService } from "../Services/IAuthService";
import { GoogleOAuthService } from "../Services/GoogleOAuthService";
import { OAuthStateStore } from "../Services/OAuthStateStore";

// api/auth/oauth
// 웹 리디렉트 방식
// 1. 웹이 /google/start?redirect_uri=<웹 콜백 주소>&state=<임의값> 으로 이동
// 2. Google 로그인 후 /google/callback 에서 계정 처리 → redirect_uri로 ?code=...&state=... 리디렉트
// 3. 웹이 state를 확인하고 POST /exchange { code } 로 JWT 발급 (코드는 1회용, 1분 유효)
// redirect_uri는 서버 자신, OAuth__AllowedRedirectOrigins에 등록한 주소, 로컬 개발용 localhost만 허용

const STATE_COOKIE = "sync_oauth_state";
const COOKIE_PATH = "/api/auth/oauth";

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const idx = part.indexOf("=");
    if (idx >= 0 && part.slice(0, idx).trim() === name) {
      try { return decodeURIComponent(part.slice(idx + 1).trim()); }
      catch { return undefined; }
    }
  }
  return undefined;
}

function redirectToApp(res: Response, redirectUri: string, params: Record<string, string | undefined>) {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
  return res.redirect(302, url.toString());
}

function sendText(res: Response, status: number, text: string) {
  return res.status(status).type("text/plain; charset=utf-8").send(text);
}

export function OAuthController(authService: IAuthService, google: GoogleOAuthService, store: OAuthStateStore): Router {
  const router = Router();
  const secureCookie = google.redirectUri?.startsWith("https://") ?? false;

  router.get("/google/start", (req, res) => {
    if (!google.isConfigured) return sendText(res, 503, "Google 로그인이 설정되지 않았습니다.");

    const redirectUri = typeof req.query.redirect_uri === "string" ? req.query.redirect_uri : "";
    if (!google.isAllowedRedirectUri(redirectUri))
      return sendText(res, 400, "허용되지 않은 redirect_uri입니다. (OAuth__AllowedRedirectOrigins 확인)");
    const clientState = typeof req.query.state === "string" ? req.query.state : undefined;

    const state = store.createState({ redirectUri, clientState });
    // 시작한 브라우저와 콜백 받은 브라우저가 같은지 확인하기 위한 쿠키
    res.cookie(STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookie,
      path: COOKIE_PATH,
      maxAge: 10 * 60 * 1000,
    });
    return res.redirect(302, google.buildAuthorizationUrl(state));
  });

  router.get("/google/callback", async (req, res) => {
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const cookieState = readCookie(req, STATE_COOKIE);
    res.clearCookie(STATE_COOKIE, { path: COOKIE_PATH });

    const pending = state ? store.takeState(state) : undefined;
    if (!pending || cookieState !== state)
      return sendText(res, 400, "로그인 요청이 만료되었거나 올바르지 않습니다. 앱에서 다시 시도해주세요.");

    if (typeof req.query.error === "string")
      return redirectToApp(res, pending.redirectUri, { error: req.query.error, state: pending.clientState });

    const code = typeof req.query.code === "string" ? req.query.code : "";
    try {
      const profile = await google.fetchProfile(code);
      const userId = await authService.findOrCreateSocialUser(profile);
      return redirectToApp(res, pending.redirectUri, { code: store.issueCode(userId), state: pending.clientState });
    } catch (ex) {
      console.error(ex);
      const error = ex instanceof UnauthorizedAccessError ? "unverified_email" : "server_error";
      return redirectToApp(res, pending.redirectUri, { error, state: pending.clientState });
    }
  });

  router.post("/exchange", action(async (req, res) => {
    const dto = bindBody<OAuthExchangeDto>(req, OAuthExchangeDtoSchema, OAuthExchangeDtoDefaults);
    const userId = store.takeCode(dto.code);
    if (userId === undefined)
      return res.status(401).json({ message: "로그인 코드가 만료되었거나 올바르지 않습니다." });
    try {
      return res.status(200).json(await authService.loginById(userId));
    } catch (ex) {
      return res.status(401).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
