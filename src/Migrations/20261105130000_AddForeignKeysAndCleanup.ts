import { Migration } from "./Migration";

// 고아 데이터 정리 + FK + 반응 집계 재계산 (docs/db-auth-migration.md M2)
// - 없는 사용자/책을 가리키는 UserBooks, Reviews 행을 "_mig_backup_*"에 보관한 뒤 삭제
//   (Reviews 삭제 시 기존 FK CASCADE로 지워지는 ReviewReactions도 미리 보관)
// - 사용자 → 책장·한줄평은 CASCADE, 책 → 책장·한줄평은 RESTRICT (책은 공유 마스터 데이터)
// - Reviews.LikeCount/EmpathyCount를 ReviewReactions 실제 개수로 맞춤
export const AddForeignKeysAndCleanup: Migration = {
  id: "20261105130000_AddForeignKeysAndCleanup",
  up: [
    `CREATE TABLE "_mig_backup_UserBooks" AS
      SELECT ub.* FROM "UserBooks" ub
      WHERE NOT EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = ub."UserId")
         OR NOT EXISTS (SELECT 1 FROM "Books" b WHERE b."Id" = ub."BookId");`,
    `CREATE TABLE "_mig_backup_Reviews" AS
      SELECT r.* FROM "Reviews" r
      WHERE NOT EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = r."WriterId")
         OR NOT EXISTS (SELECT 1 FROM "Books" b WHERE b."Id" = r."BookId");`,
    `CREATE TABLE "_mig_backup_ReviewReactions" AS
      SELECT rr.* FROM "ReviewReactions" rr
      WHERE rr."ReviewId" IN (SELECT "Id" FROM "_mig_backup_Reviews");`,

    `DELETE FROM "UserBooks" WHERE "Id" IN (SELECT "Id" FROM "_mig_backup_UserBooks");`,
    `DELETE FROM "Reviews" WHERE "Id" IN (SELECT "Id" FROM "_mig_backup_Reviews");`,

    `ALTER TABLE "UserBooks" ADD CONSTRAINT "FK_UserBooks_Users_UserId"
      FOREIGN KEY ("UserId") REFERENCES "Users" ("Id") ON DELETE CASCADE;`,
    `ALTER TABLE "UserBooks" ADD CONSTRAINT "FK_UserBooks_Books_BookId"
      FOREIGN KEY ("BookId") REFERENCES "Books" ("Id") ON DELETE RESTRICT;`,
    `ALTER TABLE "Reviews" ADD CONSTRAINT "FK_Reviews_Users_WriterId"
      FOREIGN KEY ("WriterId") REFERENCES "Users" ("Id") ON DELETE CASCADE;`,
    `ALTER TABLE "Reviews" ADD CONSTRAINT "FK_Reviews_Books_BookId"
      FOREIGN KEY ("BookId") REFERENCES "Books" ("Id") ON DELETE RESTRICT;`,

    `UPDATE "Reviews" r SET
      "LikeCount"    = (SELECT COUNT(*) FROM "ReviewReactions" x WHERE x."ReviewId" = r."Id" AND x."Type" = 'like'),
      "EmpathyCount" = (SELECT COUNT(*) FROM "ReviewReactions" x WHERE x."ReviewId" = r."Id" AND x."Type" = 'empathy');`,
  ],
  // 집계 재계산은 되돌리지 않음 (실제 반응 수가 정답)
  down: [
    `ALTER TABLE "Reviews" DROP CONSTRAINT "FK_Reviews_Books_BookId";`,
    `ALTER TABLE "Reviews" DROP CONSTRAINT "FK_Reviews_Users_WriterId";`,
    `ALTER TABLE "UserBooks" DROP CONSTRAINT "FK_UserBooks_Books_BookId";`,
    `ALTER TABLE "UserBooks" DROP CONSTRAINT "FK_UserBooks_Users_UserId";`,
    `INSERT INTO "UserBooks" SELECT * FROM "_mig_backup_UserBooks";`,
    `INSERT INTO "Reviews" SELECT * FROM "_mig_backup_Reviews";`,
    `INSERT INTO "ReviewReactions" SELECT * FROM "_mig_backup_ReviewReactions";`,
    `DROP TABLE "_mig_backup_ReviewReactions";`,
    `DROP TABLE "_mig_backup_Reviews";`,
    `DROP TABLE "_mig_backup_UserBooks";`,
  ],
};
