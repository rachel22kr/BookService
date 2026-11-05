import { configuration } from "../Common/Configuration";
import { AppDbContext, createDbContext } from "../Data/AppDbContext";
import { migrations } from "../Migrations";
import { NORMALIZED_EMAIL_SQL } from "../Migrations/20261105120000_CaseInsensitiveUserEmail";

// 이관 사전 점검 (docs/db-auth-migration.md 7.1 C1~C7). 읽기 전용, 데이터를 바꾸지 않음
// 실행: npm run build 후 npm run migrate:check  (운영 컨테이너: node dist/scripts/migrationPreflight.js)
// 종료 코드: 0 = 이관 가능, 1 = 이관 전에 처리할 문제 있음 (C1 이메일 중복, C2 bcrypt 아닌 해시)
// 개인정보 보호를 위해 이메일은 출력하지 않고 Users.Id만 출력함

interface Check {
  id: string;
  title: string;
  blocking: boolean; // true면 이관을 막는 문제
  sql: string;
  // 결과 행이 있으면 문제. 이미 적용된 마이그레이션 때문에 테이블/제약이 바뀐 경우를 위해 조건부 실행
  skipIf?: (tables: Set<string>) => string | undefined;
}

const NORMALIZED = NORMALIZED_EMAIL_SQL;

const checks: Check[] = [
  {
    id: "C1",
    title: "대소문자·공백만 다른 이메일 중복 계정 (M1 중단 원인 → 수동 정리 필요)",
    blocking: true,
    sql: `SELECT array_agg("Id" ORDER BY "Id") AS "userIds"
          FROM "Users" GROUP BY ${NORMALIZED} HAVING COUNT(*) > 1`,
  },
  {
    id: "C2",
    title: "bcrypt($2a$/$2b$) 형식이 아닌 비밀번호 해시 (테스트 로그인으로 확인 필요, 결정 사항 D3)",
    blocking: true,
    // String.raw: 정규식의 \$, \d가 JS 템플릿 이스케이프로 사라지지 않게 함
    sql: String.raw`SELECT "Id" AS "userId", LEFT("PasswordHash", 4) AS prefix, LENGTH("PasswordHash") AS length
          FROM "Users" WHERE "PasswordHash" IS NOT NULL
            AND "PasswordHash" !~ '^\$2[ab]\$\d{2}\$[./A-Za-z0-9]{53}$'`,
  },
  {
    id: "C3",
    title: "로그인 수단이 없는 계정 (비밀번호 없음 + 소셜 연결 없음) — 보고만",
    blocking: false,
    sql: `SELECT u."Id" AS "userId" FROM "Users" u
          WHERE u."PasswordHash" IS NULL
            AND NOT EXISTS (SELECT 1 FROM "UserLogins" l WHERE l."UserId" = u."Id")`,
  },
  {
    id: "C4",
    title: "고아 데이터 (M2에서 백업 후 삭제될 행 수)",
    blocking: false,
    sql: `SELECT t, n FROM (
            SELECT 'UserBooks' AS t, COUNT(*)::int AS n FROM "UserBooks" ub
             WHERE NOT EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = ub."UserId")
                OR NOT EXISTS (SELECT 1 FROM "Books" b WHERE b."Id" = ub."BookId")
            UNION ALL
            SELECT 'Reviews', COUNT(*)::int FROM "Reviews" r
             WHERE NOT EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = r."WriterId")
                OR NOT EXISTS (SELECT 1 FROM "Books" b WHERE b."Id" = r."BookId")
          ) x WHERE n > 0`,
  },
  {
    id: "C5",
    title: "반응 집계 불일치 (M2에서 재계산될 한줄평)",
    blocking: false,
    sql: `SELECT r."Id" AS "reviewId", r."LikeCount" AS "likeCount", r."EmpathyCount" AS "empathyCount",
                 COUNT(x."Id") FILTER (WHERE x."Type" = 'like')::int AS likes,
                 COUNT(x."Id") FILTER (WHERE x."Type" = 'empathy')::int AS empathies
          FROM "Reviews" r LEFT JOIN "ReviewReactions" x ON x."ReviewId" = r."Id"
          GROUP BY r."Id"
          HAVING r."LikeCount" <> COUNT(x."Id") FILTER (WHERE x."Type" = 'like')
              OR r."EmpathyCount" <> COUNT(x."Id") FILTER (WHERE x."Type" = 'empathy')`,
    skipIf: (tables) => (tables.has("reviewreactions") ? undefined : "ReviewReactions 테이블 없음"),
  },
];

const COUNT_TABLES = ["Users", "Books", "UserBooks", "Reviews", "ReviewReactions", "UserLogins", "UserPreferredGenres"];

export interface PreflightResult {
  blocking: boolean; // C1/C2 문제가 있으면 true
  rows: Record<string, unknown[]>; // 점검 ID별 결과 행 (C1~C5)
  pendingMigrations: string[];
  counts: Record<string, number | null>; // C7 (테이블 없으면 null)
}

// 리허설(migrationRehearsal.ts)에서도 같은 점검을 쓰도록 함수로 분리
export async function runPreflight(db: AppDbContext, log: (line: string) => void = console.log): Promise<PreflightResult> {
  const out: PreflightResult = { blocking: false, rows: {}, pendingMigrations: [], counts: {} };

  // 읽기 전용 트랜잭션으로 실행 (실수로라도 쓰기 불가)
  const client = await db.connect();
  try {
    await client.query("BEGIN READ ONLY");

    const tableRows = await client.query<{ name: string }>(
      `SELECT LOWER(table_name) AS name FROM information_schema.tables WHERE table_schema = current_schema()`
    );
    const tables = new Set(tableRows.rows.map((r) => r.name));

    for (const check of checks) {
      const skip = check.skipIf?.(tables);
      if (skip) {
        log(`\n[${check.id}] ${check.title}\n  - 건너뜀: ${skip}`);
        continue;
      }
      const result = await client.query(check.sql);
      out.rows[check.id] = result.rows;
      const mark = result.rowCount ? (check.blocking ? "문제" : "확인") : "정상";
      log(`\n[${check.id}] ${check.title}\n  - ${mark}: ${result.rowCount ?? 0}건`);
      for (const row of result.rows.slice(0, 50)) log(`    ${JSON.stringify(row)}`);
      if ((result.rowCount ?? 0) > 50) log(`    ... 외 ${(result.rowCount ?? 0) - 50}건`);
      if (check.blocking && result.rowCount) out.blocking = true;
    }

    // C6. 적용된 마이그레이션 / 적용 예정 마이그레이션
    const applied = tables.has("__efmigrationshistory")
      ? (await client.query<{ id: string }>(`SELECT "MigrationId" AS id FROM "__EFMigrationsHistory" ORDER BY 1`)).rows.map(
          (r) => r.id
        )
      : [];
    out.pendingMigrations = migrations.map((m) => m.id).filter((id) => !applied.includes(id));
    const unknown = applied.filter((id) => !migrations.some((m) => m.id === id));
    log(`\n[C6] 마이그레이션 이력\n  - 적용됨 ${applied.length}개, 적용 예정 ${out.pendingMigrations.length}개`);
    for (const id of out.pendingMigrations) log(`    예정: ${id}`);
    for (const id of unknown) log(`    코드에 없는 이력: ${id} (다른 브랜치에서 적용됐는지 확인)`);

    // C7. 테이블별 행 수 (이관 후 V1 비교 기준)
    log(`\n[C7] 테이블별 행 수 (이관 후 비교용으로 기록해 두세요)`);
    for (const t of COUNT_TABLES) {
      if (!tables.has(t.toLowerCase())) {
        out.counts[t] = null;
        log(`    ${t}: (테이블 없음)`);
        continue;
      }
      const r = await client.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM "${t}"`);
      out.counts[t] = r.rows[0].n;
      log(`    ${t}: ${r.rows[0].n}`);
    }

    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
  return out;
}

async function main() {
  const connectionString = configuration.getConnectionString("DefaultConnection");
  if (!connectionString) throw new Error("ConnectionStrings__DefaultConnection 환경변수가 설정되지 않았습니다.");
  const db = createDbContext(connectionString);
  let result: PreflightResult;
  try {
    result = await runPreflight(db);
  } finally {
    await db.end();
  }

  console.log(
    result.blocking
      ? "\n결과: 이관 전에 처리해야 할 문제가 있습니다 (C1/C2)."
      : "\n결과: 이관을 막는 문제가 없습니다. C3~C5는 기록만 하고 진행하세요."
  );
  process.exit(result.blocking ? 1 : 0);
}

// 직접 실행할 때만 main 실행 (리허설에서 import할 때는 실행하지 않음)
if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
