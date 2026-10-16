import fs from "fs";
import path from "path";

// ASP.NET Core IConfiguration 대체
// appsettings.json → appsettings.{환경}.json → 환경변수(예: Jwt__Key) 순으로 덮어씀
// 키는 "Jwt:Key" 형태, 대소문자 구분 없음

type ConfigTree = { [key: string]: unknown };

const environment = process.env.ASPNETCORE_ENVIRONMENT ?? "Production";

const values = new Map<string, string>();

function flatten(node: unknown, prefix: string) {
  if (node !== null && typeof node === "object" && !Array.isArray(node)) {
    for (const [k, v] of Object.entries(node as ConfigTree)) {
      flatten(v, prefix ? `${prefix}:${k}` : k);
    }
  } else if (node !== null && node !== undefined) {
    values.set(prefix.toLowerCase(), String(node));
  }
}

function loadJson(file: string) {
  const fullPath = path.resolve(process.cwd(), file);
  if (!fs.existsSync(fullPath)) return;
  // BOM 제거 후 파싱
  const text = fs.readFileSync(fullPath, "utf8").replace(/^﻿/, "");
  flatten(JSON.parse(text), "");
}

loadJson("appsettings.json");
loadJson(`appsettings.${environment}.json`);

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
