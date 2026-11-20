import { Pool, PoolConfig } from "pg";
import { migrations } from "../Migrations";

// EF Core AppDbContext 대체 (PostgreSQL 커넥션 풀 + 컬럼 매핑)
// 테이블/컬럼명은 EF가 만든 그대로 ("Users", "Books", "Reviews", "UserBooks")

export const BOOK_COLUMNS = `
  "Id" AS id, "Title" AS title, "Author" AS author, "TotalPages" AS "totalPages",
  "Isbn13" AS isbn13, "Publisher" AS publisher, "Cover" AS cover,
  "Description" AS description, "CreatedAt" AS "createdAt",
  "Category" AS category, "Genre" AS genre`;

export const USER_COLUMNS = `
  "Id" AS id, "Name" AS name, "Email" AS email,
  "PasswordHash" AS "passwordHash", "EmailVerified" AS "emailVerified", "CreatedAt" AS "createdAt"`;

export const REVIEW_COLUMNS = `
  "Id" AS id, "BookId" AS "bookId", "WriterId" AS "writerId",
  "Page" AS page, "Content" AS content, "CreatedAt" AS "createdAt",
  "LikeCount" AS "likeCount", "EmpathyCount" AS "empathyCount", "IsPrivate" AS "isPrivate",
  (SELECT u."Name" FROM "Users" u WHERE u."Id" = "Reviews"."WriterId") AS "writerName"`;

export const USER_BOOK_COLUMNS = `
  "Id" AS id, "UserId" AS "userId", "BookId" AS "bookId",
  "CurrentPage" AS "currentPage", "CompletedManually" AS "completedManually",
  "ActiveStatusOverride" AS "activeStatusOverride", "AddedAt" AS "addedAt"`;

// Npgsql 형식("Host=...;Database=...;Username=...;Password=...") 또는 postgres:// URL 파싱
export function parseConnectionString(connectionString: string): PoolConfig {
  if (/^postgres(ql)?:\/\//i.test(connectionString)) {
    return { connectionString };
  }

  const config: PoolConfig = {};
  let sslMode: string | undefined;
  let trustServerCertificate = false;

  for (const part of connectionString.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim().toLowerCase().replace(/\s+/g, " ");
    const value = part.slice(idx + 1).trim();

    switch (key) {
      case "host":
      case "server":
        config.host = value;
        break;
      case "port":
        config.port = Number(value);
        break;
      case "database":
      case "db":
        config.database = value;
        break;
      case "username":
      case "user id":
      case "userid":
      case "user":
        config.user = value;
        break;
      case "password":
      case "pwd":
        config.password = value;
        break;
      case "ssl mode":
      case "sslmode":
        sslMode = value.toLowerCase();
        break;
      case "trust server certificate":
      case "trustservercertificate":
        trustServerCertificate = value.toLowerCase() === "true";
        break;
      case "maximum pool size":
        config.max = Number(value);
        break;
      case "search path":
      case "searchpath":
        config.options = `-c search_path=${value}`;
        break;
    }
  }

  if (sslMode && sslMode !== "disable") {
    config.ssl =
      sslMode === "verifyfull" || sslMode === "verify-full" || sslMode === "verifyca"
        ? { rejectUnauthorized: !trustServerCertificate }
        : { rejectUnauthorized: false };
  }

  return config;
}

export type AppDbContext = Pool;

export function createDbContext(connectionString: string): AppDbContext {
  return new Pool(parseConnectionString(connectionString));
}

// 마이그레이션 동시 실행 방지용 advisory lock 키 (이 앱 전용 고정 상수)
const MIGRATION_LOCK_KEY = 20261105;

// db.Database.Migrate() 대체
// __EFMigrationsHistory 테이블을 그대로 사용하므로 기존 EF로 만든 DB와 호환됨
// 여러 인스턴스가 동시에 시작해도 advisory lock으로 한 곳만 적용하고, 나머지는 기다렸다가
// 적용 이력을 다시 읽어 이미 적용된 것은 건너뜀 (docs/db-auth-migration.md 9장)
export async function migrate(db: AppDbContext): Promise<void> {
  const client = await db.connect();
  let locked = false;
  try {
    await client.query(`SELECT pg_advisory_lock($1)`, [MIGRATION_LOCK_KEY]);
    locked = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS "__EFMigrationsHistory" (
        "MigrationId" character varying(150) NOT NULL,
        "ProductVersion" character varying(32) NOT NULL,
        CONSTRAINT "PK___EFMigrationsHistory" PRIMARY KEY ("MigrationId")
      );`);

    const applied = await client.query<{ MigrationId: string }>(
      `SELECT "MigrationId" FROM "__EFMigrationsHistory"`
    );
    const appliedIds = new Set(applied.rows.map((r) => r.MigrationId));

    for (const migration of migrations) {
      if (appliedIds.has(migration.id)) continue;

      console.log(`Applying migration '${migration.id}'.`);
      await client.query("BEGIN");
      try {
        for (const sql of migration.up) {
          await client.query(sql);
        }
        await client.query(
          `INSERT INTO "__EFMigrationsHistory" ("MigrationId", "ProductVersion") VALUES ($1, $2)`,
          [migration.id, "8.0.0"]
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration '${migration.id}' failed: ${err instanceof Error ? err.message : String(err)}`, {
          cause: err,
        });
      }
    }
  } finally {
    if (locked) {
      try {
        await client.query(`SELECT pg_advisory_unlock($1)`, [MIGRATION_LOCK_KEY]);
      } catch {
        // 연결이 끊긴 경우 세션 종료와 함께 잠금도 풀림
      }
    }
    client.release();
  }
}
