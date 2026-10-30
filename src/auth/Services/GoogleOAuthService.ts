import { IConfiguration } from "../../Common/Configuration";

// Google OAuth 2.0 (Authorization Code) - 서버에서 코드 교환, Client Secret은 서버에만 둠

export interface SocialProfile {
  provider: string;
  providerUserId: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

function originOf(value: string): string | undefined {
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}

export class GoogleOAuthService {
  private readonly clientId?: string;
  private readonly clientSecret?: string;
  readonly redirectUri?: string;
  // 로그인 후 돌아갈 수 있는 웹 주소(origin) 목록: OAuth__AllowedRedirectOrigins + 서버 자신(Google__RedirectUri의 origin)
  private readonly allowedOrigins: Set<string>;

  constructor(config: IConfiguration) {
    this.clientId = config.get("Google:ClientId");
    this.clientSecret = config.get("Google:ClientSecret");
    this.redirectUri = config.get("Google:RedirectUri");

    const origins = (config.get("OAuth:AllowedRedirectOrigins") ?? "").split(",").map((o) => o.trim());
    if (this.redirectUri) origins.push(this.redirectUri);
    this.allowedOrigins = new Set(origins.map(originOf).filter((o): o is string => !!o));
  }

  get isConfigured(): boolean {
    return !!(this.clientId && this.clientSecret && this.redirectUri);
  }

  // 오픈 리디렉트 방지: 허용된 origin 또는 로컬 개발용 루프백(http://localhost 등)만 허용
  isAllowedRedirectUri(value: string): boolean {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return false;
    }
    if (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return true;
    return (url.protocol === "https:" || url.protocol === "http:") && this.allowedOrigins.has(url.origin);
  }

  buildAuthorizationUrl(state: string): string {
    const params = new URLSearchParams({
      client_id: this.clientId!,
      redirect_uri: this.redirectUri!,
      response_type: "code",
      scope: "openid email profile",
      state,
      prompt: "select_account",
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  }

  async fetchProfile(code: string): Promise<SocialProfile> {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: this.clientId!,
        client_secret: this.clientSecret!,
        redirect_uri: this.redirectUri!,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) throw new Error(`Google 토큰 교환 실패 (${tokenRes.status}): ${await tokenRes.text()}`);
    const token = (await tokenRes.json()) as { access_token: string };

    const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${token.access_token}` },
    });
    if (!userRes.ok) throw new Error(`Google 사용자 정보 조회 실패 (${userRes.status})`);
    const info = (await userRes.json()) as { sub: string; email?: string; email_verified?: boolean; name?: string };

    if (!info.email) throw new Error("Google 계정에서 이메일을 가져오지 못했습니다.");

    return {
      provider: "google",
      providerUserId: info.sub,
      email: info.email,
      emailVerified: info.email_verified === true,
      name: info.name || info.email.split("@")[0],
    };
  }
}
