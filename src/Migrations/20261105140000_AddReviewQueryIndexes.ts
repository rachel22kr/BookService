import { Migration } from "./Migration";

// 조회 인덱스 (docs/db-auth-migration.md M3)
// 데이터가 수십만 행 이상이면 트랜잭션 밖에서 CREATE INDEX CONCURRENTLY로 따로 실행할 것
export const AddReviewQueryIndexes: Migration = {
  id: "20261105140000_AddReviewQueryIndexes",
  up: [
    // 스포일러 방지 조회: WHERE BookId = ? AND Page <= ? ORDER BY Page DESC, CreatedAt DESC
    `CREATE INDEX "IX_Reviews_BookId_Page_CreatedAt" ON "Reviews" ("BookId", "Page" DESC, "CreatedAt" DESC);`,
    // 내 한줄평 (/review/mine): WHERE WriterId = ? ORDER BY CreatedAt DESC, 사용자 FK
    `CREATE INDEX "IX_Reviews_WriterId_CreatedAt" ON "Reviews" ("WriterId", "CreatedAt" DESC);`,
    // 책 FK (RESTRICT 검사, 추천 집계)
    `CREATE INDEX "IX_UserBooks_BookId" ON "UserBooks" ("BookId");`,
  ],
  down: [
    `DROP INDEX "IX_UserBooks_BookId";`,
    `DROP INDEX "IX_Reviews_WriterId_CreatedAt";`,
    `DROP INDEX "IX_Reviews_BookId_Page_CreatedAt";`,
  ],
};
