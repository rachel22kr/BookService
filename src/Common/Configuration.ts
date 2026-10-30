import fs from "fs";
import path from "path";

// ASP.NET Core IConfiguration 대체
// 설정은 환경변수에서만 읽음 (예: Jwt__Key → "Jwt:Key"), 대소문자 구분 없음
// 로컬 개발용으로 프로젝트 루트의 .env 파일이 있으면 먼저 불러옴 (이미 설정된 환경변수가 우선)

const envFile = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const environment = process.env.ASPNETCORE_ENVIRONMENT ?? "Production";

const values = new Map<string, string>();
for (const [k, v] of Object.entries(process.env)) {
  if (v !== undefined) values.set(k.replace(/__/g, ":").toLowerCase(), v);
}

export const configuration = {
  environment,
  get(key: string): string | undefined {
    return values.get(key.toLowerCase());
  },
  getConnectionString(name: string): string | undefined {
    return values.get(`connectionstrings:${name}`.toLowerCase());
  },
};

export type IConfiguration = typeof configuration;
