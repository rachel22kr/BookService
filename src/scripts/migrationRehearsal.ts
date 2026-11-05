import bcrypt from "bcryptjs";
import { Pool, PoolConfig } from "pg";
import { configuration } from "../Common/Configuration";
import { migrate, parseConnectionString } from "../Data/AppDbContext";
import { migrations } from "../Migrations";
import { AuthService } from "../auth/Services/AuthService";
import { EmailVerificationService } from "../auth/Services/EmailVerificationService";
import { runPreflight } from "./migrationPreflight";

// 이관 리허설 (docs/db-auth-migration.md 7.2 [3])
// 일회용 DB를 새로 만들어 "기존 마이그레이션 5개만 적용된 운영 DB"를 재현하고, 이관 때 문제가 될 데이터를 넣은 뒤
// 사전 점검 → 마이그레이션(중단/재실행/동시 실행) → 결과·제약조건·인증 코드 동작 → down 복원까지 확인한다.
// 끝나면 일회용 DB를 삭제한다. 기존 DB(운영/개발)는 읽지도 쓰지도 않는다.
//
// 실행: npm run build 후
//   REHEARSAL_CONNECTION="Host=localhost;Port=5432;Database=postgres;Username=postgres;Password=..." npm run migrate:rehearsal
// - REHEARSAL_CONNECTION: CREATE DATABASE 권한이 있는 PostgreSQL 서버 접속 정보. Database는 접속용으로만 쓰고 건드리지 않음
// - 원격 서버는 실수 방지를 위해 기본 거부 (REHEARSAL_ALLOW_REMOTE=true로 허용)
// - REHEARSAL_KEEP=true면 확인용으로 일회용 DB를 남겨 둠
// 종료 코드: 0 = 전부 통과, 1 = 실패 항목 있음

const BASELINE_COUNT = 5; // 운영 DB에 적용돼 있는 마이그레이션 수 (설계 문서 2.1)
const PASSWORD = "rehearsal-pw-1234";

let failures = 0;
function check(ok: boolean, label: string, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail !== undefined ? `  (${typeof detail === "string" ? detail : JSON.stringify(detail)})` : ""}`);
}

function withDatabase(base: PoolConfig, database: string): PoolConfig {
  if (base.connectionString) {
    const url = new URL(base.connectionString);
    url.pathname = `/${database}`;
    return { ...base, connectionString: url.toString() };
  }
  return { ...base, database };
}

function hostOf(config: PoolConfig): string {
  if (config.connectionString) return new URL(config.connectionString).hostname;
  return config.host ?? "localhost";
}

async function errorOf(fn: () => Promise<unknown>): Promise<(Error & { code?: string }) | undefined> {
  try {
    await fn();
    return undefined;
  } catch (err) {
    return err as Error & { code?: string };
  }
}

async function count(db: Pool, sql: string, params: unknown[] = []): Promise<number> {
  return (await db.query<{ n: number }>(sql, params)).rows[0].n;
}

async function seedLegacyDatabase(db: Pool) {
  // 기존 운영 상태 재현: 마이그레이션 5개만 적용
  await db.query(`CREATE TABLE "__EFMigrationsHistory" (
    "MigrationId" character varying(150) NOT NULL,
    "ProductVersion" character varying(32) NOT NULL,
    CONSTRAINT "PK___EFMigrationsHistory" PRIMARY KEY ("MigrationId"))`);
  for (const m of migrations.slice(0, BASELINE_COUNT)) {
    for (const sql of m.up) await db.query(sql);
    await db.query(`INSERT INTO "__EFMigrationsHistory" VALUES ($1, '8.0.0')`, [m.id]);
  }

  // 이관 때 걸릴 데이터
  const hash = bcrypt.hashSync(PASSWORD, 10);
  const now = new Date();
  const users: [number, string, string, string | null][] = [
    [1, "중복A", "Dup@X.com", hash], // 2와 대소문자·공백만 다른 중복
    [2, "중복B", "dup@x.com ", hash],
    [3, "대문자", "Bob@Example.COM", hash], // 대소문자는 그대로 유지돼야 함
    [4, "탭", "\ttab@x.com\n", hash], // 탭·개행 (BTRIM으로는 안 지워짐)
    [5, "옛해시", "legacy@x.com", "AQAAAAEAACcQAAAA"], // bcrypt가 아닌 해시 (C2)
    [6, "수단없음", "none@x.com", null], // 비밀번호 없음 + 소셜 연결 없음 (C3)
  ];
  for (const [id, name, email, pw] of users) {
    await db.query(
      `INSERT INTO "Users" ("Id", "Name", "Email", "PasswordHash", "EmailVerified", "CreatedAt") VALUES ($1, $2, $3, $4, TRUE, $5)`,
      [id, name, email, pw, now]
    );
  }
  await db.query(`SELECT setval(pg_get_serial_sequence('"Users"', 'Id'), 6)`);
  await db.query(`INSERT INTO "Books" ("Id", "Title", "Author", "TotalPages", "CreatedAt") VALUES (1, '책', '저자', 300, $1)`, [now]);
  await db.query(`SELECT setval(pg_get_serial_sequence('"Books"', 'Id'), 1)`);
  // 정상 1 + 고아 2 (없는 사용자 99, 없는 책 77)
  await db.query(
    `INSERT INTO "UserBooks" ("UserId", "BookId", "CurrentPage", "AddedAt") VALUES (3, 1, 120, $1), (99, 1, 0, $1), (3, 77, 0, $1)`,
    [now]
  );
  // 정상 한줄평(LikeCount가 실제와 다름 5 ≠ 1) + 고아 한줄평(없는 작성자)
  await db.query(
    `INSERT INTO "Reviews" ("Id", "BookId", "WriterId", "Page", "Content", "CreatedAt", "LikeCount", "EmpathyCount")
     VALUES (1, 1, 3, 50, '정상', $1, 5, 0), (2, 1, 99, 30, '고아', $1, 0, 0)`,
    [now]
  );
  await db.query(`SELECT setval(pg_get_serial_sequence('"Reviews"', 'Id'), 2)`);
  await db.query(
    `INSERT INTO "ReviewReactions" ("ReviewId", "UserId", "Type", "CreatedAt") VALUES (1, 1, 'like', $1), (2, 1, 'like', $1)`,
    [now]
  );
}

async function rehearse(config: PoolConfig) {
  const db = new Pool(config);
  const db2 = new Pool(config); // 두 번째 서버 인스턴스 역할
  try {
    console.log("\n== 1. 기존 운영 DB 재현 (마이그레이션 5개 + 문제 데이터)");
    await seedLegacyDatabase(db);
    const before = await runPreflight(db, () => {});
    check(before.blocking, "사전 점검: 이메일 중복/옛 해시가 있으면 이관 차단");
    check(JSON.stringify(before.rows.C1) === JSON.stringify([{ userIds: [1, 2] }]), "사전 점검 C1: 중복 계정 Id 1,2", before.rows.C1);
    check(before.rows.C2?.length === 1, "사전 점검 C2: bcrypt 아닌 해시 1건", before.rows.C2);
    check(before.rows.C3?.length === 1, "사전 점검 C3: 로그인 수단 없는 계정 1건", before.rows.C3);
    check(JSON.stringify(before.rows).search(/@/) < 0, "사전 점검 결과에 이메일이 들어가지 않음");
    check(before.pendingMigrations.length === migrations.length - BASELINE_COUNT, "사전 점검 C6: 적용 예정 마이그레이션", before.pendingMigrations);

    console.log("\n== 2. 중복이 있을 때 M1 중단");
    const err = await errorOf(() => migrate(db));
    check(!!err && /1,2/.test(err.message) && !/@/.test(err.message), "M1이 중복 Id만 알리고 중단", err?.message);
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "__EFMigrationsHistory"`)) === BASELINE_COUNT, "실패 후 적용 이력 그대로");
    check((await count(db, `SELECT COUNT(*)::int AS n FROM pg_tables WHERE tablename LIKE '\\_mig\\_backup%'`)) === 0, "실패 후 백업 테이블도 롤백");
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "Users" WHERE "Email" = 'Bob@Example.COM'`)) === 1, "실패 후 데이터 변경 없음");

    console.log("\n== 3. 수동 정리 후 두 인스턴스가 동시에 마이그레이션");
    await db.query(`DELETE FROM "Users" WHERE "Id" = 2`); // 운영자가 남길 계정을 정해 정리했다고 가정
    const results = await Promise.allSettled([migrate(db), migrate(db2)]);
    check(results.every((r) => r.status === "fulfilled"), "동시 실행 둘 다 성공 (advisory lock)", results.map((r) => r.status));
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "__EFMigrationsHistory"`)) === migrations.length, "모든 마이그레이션이 한 번씩 기록됨");

    console.log("\n== 4. 데이터 정제 결과");
    const emails = Object.fromEntries(
      (await db.query<{ id: number; email: string }>(`SELECT "Id" AS id, "Email" AS email FROM "Users"`)).rows.map((r) => [r.id, r.email])
    );
    check(emails[3] === "Bob@Example.COM", "이메일 대소문자 그대로 유지", emails[3]);
    check(emails[4] === "tab@x.com", "이메일 앞뒤 탭·개행 제거", JSON.stringify(emails[4]));
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "_mig_backup_Users_Email"`)) === 1, "공백 제거한 이메일 1건 원래 값 백업");
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "UserBooks"`)) === 1, "고아 책장 2건 삭제");
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "_mig_backup_UserBooks"`)) === 2, "고아 책장 2건 백업");
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "_mig_backup_Reviews"`)) === 1, "고아 한줄평 1건 백업");
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "_mig_backup_ReviewReactions"`)) === 1, "고아 한줄평의 반응 1건 백업");
    check((await count(db, `SELECT "LikeCount" AS n FROM "Reviews" WHERE "Id" = 1`)) === 1, "LikeCount 재계산 (5 → 1)");
    const after = await runPreflight(db, () => {});
    check(!after.rows.C1?.length, "이관 후 C1(중복) 0건");
    check(!after.rows.C4?.length && !after.rows.C5?.length, "이관 후 C4(고아)·C5(집계 불일치) 0건 (검증 V9)");
    check(after.counts.UserBooks === before.counts.UserBooks! - 2 && after.counts.Reviews === before.counts.Reviews! - 1, "행 수 차이 = 삭제한 고아 행 수 (검증 V1)", { before: before.counts, after: after.counts });

    console.log("\n== 5. 제약조건");
    const ck = await errorOf(() => db.query(`INSERT INTO "Users" ("Name", "Email", "EmailVerified", "CreatedAt") VALUES ('x', ' pad@X.com', TRUE, now())`));
    check(ck?.code === "23514", "앞뒤 공백 있는 이메일 저장 거부 (CHECK)", ck?.code);
    const uq = await errorOf(() => db.query(`INSERT INTO "Users" ("Name", "Email", "EmailVerified", "CreatedAt") VALUES ('x', 'bob@example.com', TRUE, now())`));
    check(uq?.code === "23505", "대소문자만 다른 같은 이메일 저장 거부 (UNIQUE LOWER)", uq?.code);
    const fkBook = await errorOf(() => db.query(`DELETE FROM "Books" WHERE "Id" = 1`));
    check(fkBook?.code === "23001" || fkBook?.code === "23503", "책장·한줄평이 있는 책 삭제 차단 (RESTRICT)", fkBook?.code);
    const fkUser = await errorOf(() => db.query(`INSERT INTO "UserBooks" ("UserId", "BookId", "CurrentPage", "AddedAt") VALUES (12345, 1, 0, now())`));
    check(fkUser?.code === "23503", "없는 사용자로 책장 추가 거부 (FK)", fkUser?.code);

    console.log("\n== 6. 인증 코드");
    const emailVerification = new EmailVerificationService(db, { send: async () => {} });
    // 가입 테스트용: 인증 완료 상태로 간주
    emailVerification.isVerified = async () => true;
    const auth = new AuthService(db, configuration, emailVerification);
    const login = await errorOf(() => auth.login({ email: "  BOB@Example.com ", password: PASSWORD }));
    check(!login, "대소문자·공백 섞인 이메일로 로그인 (검증 V4)", login?.message);
    const legacy = await errorOf(() => auth.login({ email: "legacy@x.com", password: PASSWORD }));
    check(legacy?.name === "UnauthorizedAccessError", "옛 해시 계정은 500이 아니라 로그인 실패로 처리", legacy?.name);
    const signups = await Promise.allSettled(
      [0, 1, 2].map(() => auth.register({ name: "동시", email: "Race@X.com", password: PASSWORD, passwordConfirm: PASSWORD }))
    );
    const rejected = signups.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    check(
      signups.length - rejected.length === 1 && rejected.every((r) => r.reason?.name === "InvalidOperationError"),
      "같은 이메일 동시 가입: 1건만 성공, 나머지 '이미 가입된 이메일' (검증 V8)",
      rejected.map((r) => r.reason?.name)
    );
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "Users" WHERE "Email" = 'Race@X.com'`)) === 1, "입력한 대소문자 그대로 저장 (검증 V7)");
    const dupCase = await errorOf(() => auth.register({ name: "x", email: "RACE@x.com", password: PASSWORD, passwordConfirm: PASSWORD }));
    check(dupCase?.name === "InvalidOperationError", "대소문자만 바꾼 재가입 거부 (검증 V8)", dupCase?.name);
    const profile = { provider: "google", providerUserId: "rehearsal-sub", email: "Social@X.com", name: "소셜", emailVerified: true };
    const socialIds = await Promise.all([0, 1, 2].map(() => auth.findOrCreateSocialUser(profile)));
    check(new Set(socialIds).size === 1, "같은 Google 계정 동시 로그인 → 같은 UserId", socialIds);
    const linkedId = await auth.findOrCreateSocialUser({ ...profile, providerUserId: "rehearsal-sub-2", email: "BOB@example.com" });
    check(linkedId === 3, "소셜 로그인이 대소문자 다른 기존 이메일 계정에 연결", linkedId);

    console.log("\n== 7. 조회 인덱스 (검증 V11)");
    const client = await db.connect();
    try {
      await client.query("SET enable_seqscan = off"); // 테스트 데이터가 적어서 강제로 인덱스 경로 확인
      const plan = async (sql: string) =>
        (await client.query<{ "QUERY PLAN": string }>(`EXPLAIN ${sql}`)).rows.map((r) => r["QUERY PLAN"]).join("\n");
      const near = await plan(`SELECT * FROM "Reviews" WHERE "BookId" = 1 AND "Page" <= 100 ORDER BY "Page" DESC, "CreatedAt" DESC`);
      check(near.includes("IX_Reviews_BookId_Page_CreatedAt") && !/\bSort\b/.test(near), "한줄평 조회가 인덱스로 정렬까지 처리");
      const mine = await plan(`SELECT * FROM "Reviews" WHERE "WriterId" = 3 ORDER BY "CreatedAt" DESC`);
      check(mine.includes("IX_Reviews_WriterId_CreatedAt") && !/\bSort\b/.test(mine), "내 한줄평 조회가 인덱스로 정렬까지 처리");
      const email = await plan(`SELECT * FROM "Users" WHERE LOWER("Email") = 'bob@example.com'`);
      check(email.includes("IX_Users_Email"), "이메일 조회가 IX_Users_Email 사용");
    } finally {
      client.release();
    }

    console.log("\n== 8. down (보조 롤백 수단)");
    // 리허설 중 추가한 계정은 정리 (down 후 원래 데이터만 비교)
    await db.query(`DELETE FROM "Users" WHERE "Id" > 6`);
    for (const m of [...migrations].slice(BASELINE_COUNT).reverse()) {
      for (const sql of m.down) await db.query(sql);
      await db.query(`DELETE FROM "__EFMigrationsHistory" WHERE "MigrationId" = $1`, [m.id]);
    }
    const restored = await db.query<{ email: string }>(`SELECT "Email" AS email FROM "Users" WHERE "Id" IN (3, 4) ORDER BY "Id"`);
    check(restored.rows[0]?.email === "Bob@Example.COM" && restored.rows[1]?.email === "\ttab@x.com\n", "원래 이메일 복원");
    check((await count(db, `SELECT COUNT(*)::int AS n FROM "UserBooks"`)) === 3, "삭제했던 고아 책장 복원");
    check((await count(db, `SELECT COUNT(*)::int AS n FROM pg_tables WHERE tablename LIKE '\\_mig\\_backup%'`)) === 0, "백업 테이블 정리");
    const reapply = await errorOf(() => migrate(db));
    check(!reapply, "down 후 다시 적용 가능", reapply?.message);
  } finally {
    await db.end();
    await db2.end();
  }
}

async function main() {
  const adminConnection = process.env.REHEARSAL_CONNECTION;
  if (!adminConnection)
    throw new Error(
      "REHEARSAL_CONNECTION 환경변수가 필요합니다. 예: Host=localhost;Port=5432;Database=postgres;Username=postgres;Password=..."
    );
  const adminConfig = parseConnectionString(adminConnection);
  const host = hostOf(adminConfig);
  if (!["localhost", "127.0.0.1", "::1"].includes(host) && process.env.REHEARSAL_ALLOW_REMOTE !== "true")
    throw new Error(`원격 서버(${host})에서는 실행하지 않습니다. 의도한 경우 REHEARSAL_ALLOW_REMOTE=true로 실행하세요.`);
  // 인증 코드가 쓰는 JWT 키 (리허설 전용, 실제 키가 있으면 그대로 사용)
  if (!configuration.get("Jwt:Key")) process.env.Jwt__Key = "migration-rehearsal-only-key-0123456789";

  const dbName = `migration_rehearsal_${Date.now()}`;
  const admin = new Pool(adminConfig);
  await admin.query(`CREATE DATABASE "${dbName}"`);
  console.log(`일회용 DB 생성: ${dbName} (서버 ${host})`);

  try {
    await rehearse(withDatabase(adminConfig, dbName));
  } catch (err) {
    failures++;
    console.error("\n리허설 중 예외:", err);
  } finally {
    if (process.env.REHEARSAL_KEEP === "true") {
      console.log(`\n일회용 DB를 남겨 둡니다: ${dbName}`);
    } else {
      await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
      console.log(`\n일회용 DB 삭제: ${dbName}`);
    }
    await admin.end();
  }

  console.log(failures === 0 ? "\n결과: 리허설 통과" : `\n결과: 실패 ${failures}건`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
