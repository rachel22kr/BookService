import { configuration } from "../Common/Configuration";
import { createDbContext, migrate } from "../Data/AppDbContext";

// 마이그레이션만 따로 실행 (docs/db-auth-migration.md 9장)
// 운영: 서버는 SKIP_DB_MIGRATIONS=true로 띄우고, 배포 파이프라인에서 이 명령을 먼저 실행
//   실패하면 배포가 멈추고 기존 서버는 그대로 동작함
// 실행: npm run build 후 npm run migrate  (운영 컨테이너: node dist/scripts/migrate.js)
async function main() {
  const connectionString = configuration.getConnectionString("DefaultConnection");
  if (!connectionString) throw new Error("ConnectionStrings__DefaultConnection 환경변수가 설정되지 않았습니다.");
  const db = createDbContext(connectionString);
  try {
    await migrate(db);
    console.log("마이그레이션 완료");
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
