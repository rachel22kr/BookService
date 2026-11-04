import { Migration } from "./Migration";

// 이메일 정규화 (docs/db-auth-migration.md M1)
// - 대소문자·앞뒤 공백만 다른 중복 계정이 있으면 중단 (자동 병합하지 않음, 수동 정리 후 다시 실행)
//   오류 메시지에는 이메일 대신 계정 Id만 남김 (서버 로그에 개인정보가 남지 않도록)
// - 바뀌는 행은 "_mig_backup_Users_Email"에 원래 값을 보관한 뒤 정규화
// - 이메일 유일성 + 정규화 형식을 DB 제약조건으로 보장
// 정규화 규칙은 앱의 normalizeEmail()(trim + toLowerCase)과 맞춤.
// BTRIM은 공백(' ')만 지우므로 탭·개행까지 지우도록 정규식으로 앞뒤 공백 문자를 제거한다.
// 로그인·가입 쿼리는 입력값을 normalizeEmail()로 바꾼 뒤 "Email" = $1 로 비교 (설계 문서 10.1 C1)

// String.raw: \s가 JS 템플릿 이스케이프로 사라지지 않게 함 (사전 점검 스크립트도 같은 식을 사용)
export const NORMALIZED_EMAIL_SQL = String.raw`LOWER(REGEXP_REPLACE("Email", '^\s+|\s+$', '', 'g'))`;
const NORMALIZED = NORMALIZED_EMAIL_SQL;

export const NormalizeUserEmail: Migration = {
  id: "20261105120000_NormalizeUserEmail",
  up: [
    `DO $$
    DECLARE dup text;
    BEGIN
      SELECT string_agg(ids, ' / ') INTO dup FROM (
        SELECT array_to_string(array_agg("Id" ORDER BY "Id"), ',') AS ids FROM "Users"
        GROUP BY ${NORMALIZED} HAVING COUNT(*) > 1
      ) d;
      IF dup IS NOT NULL THEN
        RAISE EXCEPTION '이메일 중복 계정이 있어 이관을 중단합니다. 수동으로 정리한 뒤 다시 실행하세요. 중복 Users.Id 묶음: %', dup;
      END IF;
    END $$;`,
    `CREATE TABLE "_mig_backup_Users_Email" AS
      SELECT "Id", "Email" FROM "Users" WHERE "Email" <> ${NORMALIZED};`,
    `UPDATE "Users" SET "Email" = ${NORMALIZED} WHERE "Email" <> ${NORMALIZED};`,
    `CREATE UNIQUE INDEX "IX_Users_Email" ON "Users" ("Email");`,
    `ALTER TABLE "Users" ADD CONSTRAINT "CK_Users_Email_Normalized" CHECK ("Email" = ${NORMALIZED});`,
  ],
  // 백업 테이블을 지운 뒤에는 원래 대소문자를 복원할 수 없음 (그때는 스키마만 되돌릴 것)
  down: [
    `ALTER TABLE "Users" DROP CONSTRAINT "CK_Users_Email_Normalized";`,
    `DROP INDEX "IX_Users_Email";`,
    `UPDATE "Users" u SET "Email" = b."Email" FROM "_mig_backup_Users_Email" b WHERE u."Id" = b."Id";`,
    `DROP TABLE "_mig_backup_Users_Email";`,
  ],
};
