import { Migration } from "./Migration";

// 도서 직접 등록: 누가 등록했는지 기록 (외부 API로 들어온 책은 NULL)
// - 비정상 데이터가 들어왔을 때 등록자 추적, 사용자별 등록 횟수 제한에 사용
// - 사용자가 탈퇴해도 책은 다른 사람 책장·한줄평이 쓰는 공유 데이터라 남기고 등록자만 비움 (SET NULL)
export const AddBookRegisteredBy: Migration = {
  id: "20261110120000_AddBookRegisteredBy",
  up: [
    `ALTER TABLE "Books" ADD COLUMN "RegisteredBy" integer NULL;`,
    `ALTER TABLE "Books" ADD CONSTRAINT "FK_Books_Users_RegisteredBy"
      FOREIGN KEY ("RegisteredBy") REFERENCES "Users" ("Id") ON DELETE SET NULL;`,
    // 등록 횟수 제한: WHERE RegisteredBy = ? AND CreatedAt > ?
    `CREATE INDEX "IX_Books_RegisteredBy_CreatedAt" ON "Books" ("RegisteredBy", "CreatedAt")
      WHERE "RegisteredBy" IS NOT NULL;`,
  ],
  down: [
    `DROP INDEX "IX_Books_RegisteredBy_CreatedAt";`,
    `ALTER TABLE "Books" DROP CONSTRAINT "FK_Books_Users_RegisteredBy";`,
    `ALTER TABLE "Books" DROP COLUMN "RegisteredBy";`,
  ],
};
