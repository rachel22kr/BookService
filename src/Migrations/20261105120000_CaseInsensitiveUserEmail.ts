import { Migration } from "./Migration";

// 이메일 대소문자 구분 없는 유일성 (docs/db-auth-migration.md M1)
// - 저장값의 대소문자는 바꾸지 않음 (사용자가 입력한 그대로 보관). 비교만 LOWER()로 대소문자 구분 없이 함
// - 대소문자·앞뒤 공백만 다른 중복 계정이 있으면 중단 (자동 병합하지 않음, 수동 정리 후 다시 실행)
//   오류 메시지에는 이메일 대신 계정 Id만 남김 (서버 로그에 개인정보가 남지 않도록)
// - 앞뒤 공백이 붙은 행만 "_mig_backup_Users_Email"에 원래 값을 보관한 뒤 공백 제거
// - LOWER("Email") 유니크 인덱스로 대소문자만 다른 중복 가입을 DB에서 막음
// 로그인·가입 쿼리는 입력값을 normalizeEmail()(trim + toLowerCase)로 바꾼 뒤 LOWER("Email") = $1 로 비교
// (인덱스 식과 같아서 IX_Users_Email을 사용함. 설계 문서 10.1 C1, C7)
// BTRIM은 공백(' ')만 지우므로 탭·개행까지 지우도록 정규식으로 앞뒤 공백 문자를 제거한다 (JS trim()과 맞춤).

// String.raw: \s가 JS 템플릿 이스케이프로 사라지지 않게 함 (사전 점검 스크립트도 같은 식을 사용)
export const TRIMMED_EMAIL_SQL = String.raw`REGEXP_REPLACE("Email", '^\s+|\s+$', '', 'g')`;
// 중복 판정 기준 (대소문자·앞뒤 공백 무시)
export const NORMALIZED_EMAIL_SQL = `LOWER(${TRIMMED_EMAIL_SQL})`;
const TRIMMED = TRIMMED_EMAIL_SQL;

export const CaseInsensitiveUserEmail: Migration = {
  id: "20261105120000_CaseInsensitiveUserEmail",
  up: [
    `DO $$
    DECLARE dup text;
    BEGIN
      SELECT string_agg(ids, ' / ') INTO dup FROM (
        SELECT array_to_string(array_agg("Id" ORDER BY "Id"), ',') AS ids FROM "Users"
        GROUP BY ${NORMALIZED_EMAIL_SQL} HAVING COUNT(*) > 1
      ) d;
      IF dup IS NOT NULL THEN
        RAISE EXCEPTION '이메일 중복 계정이 있어 이관을 중단합니다. 수동으로 정리한 뒤 다시 실행하세요. 중복 Users.Id 묶음: %', dup;
      END IF;
    END $$;`,
    `CREATE TABLE "_mig_backup_Users_Email" AS
      SELECT "Id", "Email" FROM "Users" WHERE "Email" <> ${TRIMMED};`,
    `UPDATE "Users" SET "Email" = ${TRIMMED} WHERE "Email" <> ${TRIMMED};`,
    `CREATE UNIQUE INDEX "IX_Users_Email" ON "Users" (LOWER("Email"));`,
    `ALTER TABLE "Users" ADD CONSTRAINT "CK_Users_Email_Trimmed" CHECK ("Email" = ${TRIMMED});`,
  ],
  // 백업 테이블을 지운 뒤에는 원래 공백을 복원할 수 없음 (그때는 스키마만 되돌릴 것)
  down: [
    `ALTER TABLE "Users" DROP CONSTRAINT "CK_Users_Email_Trimmed";`,
    `DROP INDEX "IX_Users_Email";`,
    `UPDATE "Users" u SET "Email" = b."Email" FROM "_mig_backup_Users_Email" b WHERE u."Id" = b."Id";`,
    `DROP TABLE "_mig_backup_Users_Email";`,
  ],
};
