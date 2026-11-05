# DB 및 사용자 인증 데이터 이관 구조 설계

- WBS ID: 1.1.2.2
- 담당자: 박재웅
- 작성일: 2026-11-04
- 기준: `main` 백엔드 (Node.js + Express + PostgreSQL), `src/Migrations` 5개 적용 상태
- 연계: 1.2.1.1 이메일 인증·소셜 로그인 (하성연), 1.2.1.4 내 책장 독서 상태, 1.3.2.1 운영 서버·CI/CD (하성연)

이 문서는 **기존 BookService DB를 BookMarked 서비스 구조로 옮길 때**의 스키마 변경, 데이터 정제, 사용자 인증 데이터 처리 규칙과 실행 절차를 정의한다. 필요한 마이그레이션과 코드 변경 목록은 [6장](#6-마이그레이션-단계)과 [10장](#10-연계-코드-변경-및-결정-필요-사항)에 정리했다.

### 구현 현황 (2026-11-04)

| 구분 | 상태 |
| --- | --- |
| M1~M3 마이그레이션 | 구현, `src/Migrations/index.ts`에 등록 (운영 DB 미적용. 2장의 "5개 적용"은 운영 DB 기준) |
| M4 독서 상태 | **보류**: D1(백필 규칙)과 1.2.1.4 API 계약 합의 후 구현 |
| M5 OAuth 저장소 | **보류**: D4(인스턴스 1대 유지) |
| 코드 변경 C1, C2, C4, C7, C8 | 구현 |
| 사전 점검 스크립트 | `npm run migrate:check` (7.1 C1~C7 자동 실행, 읽기 전용) |
| 리허설 스크립트 | `npm run migrate:rehearsal` (`src/scripts/migrationRehearsal.ts`). 2026-11-04 PostgreSQL 18에서 41개 항목 전부 통과 (7.2 참고) |

## 1. 목적과 범위

| 구분 | 내용 |
| --- | --- |
| 목적 | 기존 사용자가 **재가입·재로그인 없이** 새 구조에서 계속 서비스를 쓸 수 있게 하고, 이관 과정에서 인증 데이터의 무결성(이메일 유일성, 비밀번호 해시, 소셜 연결)을 보장한다 |
| 범위 ① | 같은 DB 안에서의 스키마 진화: 제약조건·인덱스 추가, 데이터 정제, 신규 컬럼 백필 |
| 범위 ② | DB 인스턴스 이전: 로컬/기존 서버 → 클라우드 PostgreSQL (1.3.2.1과 연계) |
| 범위 밖 | ORM 도입, NestJS 전환 (2026-10-30 Express 유지 결정), 신규 기능 API 설계 |

## 2. 현재 상태 분석

### 2.1 스키마 (마이그레이션 5개 적용 기준)

| 테이블 | 주요 컬럼 | 제약조건 / 인덱스 |
| --- | --- | --- |
| `Users` | Id, Name, Email, PasswordHash(NULL 허용), EmailVerified, CreatedAt | PK만 있음. **Email 유일성 제약 없음** |
| `Books` | Id, Title, Author, TotalPages, Isbn13, Publisher, Cover, Description, Category, Genre, CreatedAt | `IX_Books_Isbn13` (UNIQUE), `IX_Books_Genre` |
| `UserBooks` | Id, UserId, BookId, CurrentPage, AddedAt | `IX_UserBooks_UserId_BookId` (UNIQUE). **FK 없음** |
| `Reviews` | Id, BookId, WriterId, Page, Content, CreatedAt, LikeCount, EmpathyCount | PK만 있음. **FK 없음, 조회용 인덱스 없음** |
| `ReviewReactions` | Id, ReviewId, UserId, Type, CreatedAt | FK(Reviews, Users) CASCADE, (ReviewId, UserId, Type) UNIQUE |
| `UserLogins` | Id, UserId, Provider, ProviderUserId, CreatedAt | FK(Users) CASCADE, (Provider, ProviderUserId) UNIQUE |
| `UserPreferredGenres` | Id, UserId, Genre, CreatedAt | FK(Users) CASCADE, (UserId, Genre) UNIQUE |
| `EmailVerifications` | Id, Email, CodeHash, Attempts, ExpiresAt, LastSentAt, VerifiedAt | Email UNIQUE |
| `__EFMigrationsHistory` | MigrationId, ProductVersion | 적용 이력 (EF Core 시절 테이블 그대로 사용) |

### 2.2 마이그레이션 실행 방식 (`src/Data/AppDbContext.ts` `migrate()`)

- 서버 시작 시 `src/Migrations/index.ts` 배열 순서대로, `__EFMigrationsHistory`에 없는 것만 적용한다.
- 마이그레이션 하나 = 트랜잭션 하나. 실패하면 해당 마이그레이션만 롤백하고 서버 시작이 중단된다.
- `SKIP_DB_MIGRATIONS=true`면 건너뛴다.
- `down` SQL은 정의돼 있지만 **실행하는 코드가 없다**.
- 여러 인스턴스가 동시에 시작하면 같은 마이그레이션을 동시에 적용하려 할 수 있다 (잠금 없음).

### 2.3 인증 데이터 저장 방식

| 항목 | 현재 방식 | 관련 코드 |
| --- | --- | --- |
| 비밀번호 | bcrypt (`bcryptjs`, cost 10) 해시를 `Users.PasswordHash`에 저장. 소셜 전용 계정은 NULL | `src/auth/Services/AuthService.ts` |
| 이메일 | 가입·소셜 로그인 시 앞뒤 공백만 제거하고 **입력한 대소문자 그대로** 저장. 조회·중복 검사는 `LOWER("Email") = normalizeEmail(입력)`으로 대소문자 구분 없이 비교 | `normalizeEmail()` |
| 이메일 인증 | `EmailVerifications`에 코드 해시 보관 (10분 만료, 인증 후 30분 안에 가입). 가입 완료 시 삭제 | `EmailVerificationService.ts` |
| 소셜 로그인 | `UserLogins`에 (Provider, ProviderUserId) → UserId 연결 | `findOrCreateSocialUser()` |
| 토큰 | JWT HS256, 7일, `sub` = Users.Id. 키는 `Jwt__Key`를 ASCII 바이트로 변환 | `buildAuthResponse()` |
| OAuth 진행 상태 | state(10분), 교환 코드(1분)를 **서버 메모리**에 보관 | `OAuthStateStore.ts` |

### 2.4 이관 전에 해결해야 할 문제

| No | 문제 | 영향 |
| --- | --- | --- |
| P1 | `Users.Email`에 유일성 제약이 없다. 가입은 `LOWER(Email)`로 중복을 검사하지만, 정규화 도입 전 데이터에는 대소문자만 다른 중복이나 대문자가 섞인 이메일이 남아 있을 수 있다 | 로그인은 `"Email" = $1`로 정확히 일치하는 값만 찾으므로, 대문자가 섞인 기존 계정은 소문자로 입력하면 로그인할 수 없다. 동시 가입 시 중복 계정이 생길 수 있다 |
| P2 | `UserBooks`, `Reviews`에 FK가 없다 | 삭제된 사용자나 책을 가리키는 고아 데이터가 생길 수 있다. 취향 분석 집계(`TasteService`)가 이 데이터까지 포함한다 |
| P3 | `Reviews.LikeCount/EmpathyCount`는 집계 컬럼이다 | 수동 수정이나 부분 복원이 있으면 `ReviewReactions` 실제 개수와 어긋날 수 있다 |
| P4 | `Reviews`에 `(BookId, Page)` 인덱스가 없다 | 핵심 조회(`Page <= currentPage ORDER BY Page DESC`)가 데이터가 늘면 전체 스캔이 된다 |
| P5 | OAuth state와 교환 코드가 메모리에 있다 | 인스턴스가 2대 이상이거나 재시작되면 진행 중이던 Google 로그인이 실패한다 |
| P6 | 마이그레이션 실행에 잠금이 없다 | 다중 인스턴스 배포 시 동시 적용 충돌 |
| P7 | `UserBooks`에 독서 상태가 없다 (1.2.1.4 요구) | 상태 컬럼을 추가할 때 기존 데이터 기본값을 정해야 한다 |

## 3. 목표 구조

```
Users (LOWER(Email) UNIQUE, 앞뒤 공백 없음 CHECK)
 ├─< UserLogins            FK CASCADE   (기존 유지)
 ├─< UserPreferredGenres   FK CASCADE   (기존 유지)
 ├─< UserBooks             FK CASCADE  ── FK RESTRICT ─> Books   (+ ReadingStatus)
 ├─< Reviews (WriterId)    FK CASCADE  ── FK RESTRICT ─> Books   (+ 조회 인덱스)
 └─< ReviewReactions       FK CASCADE  ── FK CASCADE  ─> Reviews (기존 유지)
EmailVerifications (이관 대상 아님, 일시 데이터)
OAuthStates / OAuthCodes (선택: 다중 인스턴스 운영 시)
```

FK 삭제 규칙
- 사용자 → 사용자 소유 데이터(책장, 한줄평)는 `CASCADE`. 기존 `UserLogins`, `ReviewReactions`, `UserPreferredGenres`와 맞춘다.
- 책 → 책장·한줄평은 `RESTRICT`. 책은 여러 사용자가 공유하는 마스터 데이터라 실수로 지우면 다른 사용자의 기록까지 사라지기 때문이다.

## 4. 이관 대상 데이터 분류

| 테이블 | 처리 | 규칙 |
| --- | --- | --- |
| `Users` | **정제 후 이관** | 이메일 앞뒤 공백 제거(대소문자 유지), 중복 해소, Id 보존 (5장) |
| `UserLogins` | 그대로 이관 | UserId 보존이 전제 |
| `Books` | 그대로 이관 | Id 보존. 장르·페이지 누락분은 이관 후 `npm run backfill:books`로 보강 (선택) |
| `UserBooks` | **정제 후 이관** | 고아 행 제거, ReadingStatus 백필 |
| `Reviews` | **정제 후 이관** | 고아 행 제거, 반응 카운트 재계산 |
| `ReviewReactions` | 그대로 이관 | FK로 이미 정합성 보장 |
| `UserPreferredGenres` | 그대로 이관 | FK로 이미 정합성 보장 |
| `EmailVerifications` | **이관하지 않음** | 최대 30분짜리 일시 데이터. 이관 시점에 인증 중이던 사용자는 코드를 다시 받는다 |
| `__EFMigrationsHistory` | 그대로 이관 | 빠지면 서버 시작 시 모든 마이그레이션을 다시 실행하려다 실패한다 |

정제 과정에서 삭제하거나 수정하는 행은 모두 `_mig_backup_<테이블>` 테이블에 먼저 복사한다. 정제는 되돌릴 수 없는 작업이기 때문이다. 백업 테이블은 운영 검증이 끝난 뒤(최소 2주) 삭제한다.

## 5. 사용자 인증 데이터 이관 규칙

### 5.1 이메일 대소문자 처리와 중복 처리

1. **사전 점검**으로 `LOWER(TRIM(Email))` 기준 중복 계정을 찾는다 (7.1의 쿼리 C1).
2. 중복이 **있으면 마이그레이션을 중단**한다 (`RAISE EXCEPTION`으로 목록 출력).
   - 자동 병합은 하지 않는다. 두 계정 모두 책장, 한줄평, 반응을 가질 수 있고, `UserBooks (UserId, BookId)` 같은 유일성 제약 때문에 기계적으로 합치면 데이터가 충돌하거나 사라진다.
   - 운영자가 계정 소유자와 확인한 뒤 남길 계정을 정해 수동으로 정리하고 다시 실행한다. 현재 사용자 규모(팀 프로젝트)에서는 수동 처리가 가장 안전하다.
3. 중복이 없으면 Email의 **앞뒤 공백만** 제거한다. 대소문자는 바꾸지 않는다 (사용자가 입력한 표기를 그대로 보관).
4. 제약조건을 추가한다.
   - `UNIQUE (LOWER("Email"))`: 대소문자만 다른 중복 가입과 동시 가입 경쟁 상태까지 DB가 막아준다.
   - `CHECK ("Email" = TRIM("Email"))`: 앞뒤 공백이 붙은 값이 들어오지 못하게 한다.
5. 로그인·가입·소셜 로그인 쿼리는 `LOWER("Email") = $1`, 입력값은 `normalizeEmail()`(trim + 소문자)로 비교한다. 인덱스 식과 같아서 `IX_Users_Email`을 그대로 사용한다 (10장 C1, C7).

### 5.2 비밀번호 해시

- 해시는 **그대로 옮긴다**. bcrypt는 단방향이라 다른 형식으로 다시 해시할 수 없고, 바꿀 필요도 없다.
- 사전 점검(쿼리 C2)으로 형식을 확인한다.
  - `$2a$` / `$2b$` + cost 2자리 + 53자: `bcryptjs`로 검증 가능, 정상.
  - 그 외 형식(예: .NET 시절 다른 라이브러리 해시, `$2y$`): 이관 전에 테스트 계정으로 실제 로그인이 되는지 확인한다. 검증할 수 없는 해시가 있으면 해당 계정 목록을 따로 보고한다.
- 현재 비밀번호 재설정 기능이 없으므로, 해시가 깨진 계정은 Google 로그인으로 연결하거나 수동 조치가 필요하다 (10장 결정 사항 D3).
- NULL 해시는 소셜 전용 계정이므로 정상이다. 단, NULL이면서 `UserLogins` 연결도 없는 계정은 로그인 수단이 없으므로 따로 보고한다 (쿼리 C3).

### 5.3 이메일 인증 여부 (`EmailVerified`)

- 기존 회원은 마이그레이션 `20261018120000`에서 이미 `TRUE`로 채워져 있다. 이관 시 값을 바꾸지 않는다.
- 새 가입자는 인증을 마쳐야 가입되므로 항상 `TRUE`다. 현재 코드에서는 `FALSE`가 나오는 경로가 없다.

### 5.4 소셜 로그인 연결 (`UserLogins`)

- UserId가 보존되므로 그대로 옮긴다.
- Google 계정의 `sub`(ProviderUserId)는 Google 쪽에서 고정된 값이라 이관 후에도 같은 계정으로 연결된다.
- DB 이전과 함께 **도메인이 바뀌면** `Google__RedirectUri`를 새 주소로 바꾸고 Google Cloud Console의 "승인된 리디렉션 URI"에도 추가해야 한다. 이전 주소는 롤백 기간 동안 남겨 둔다.

### 5.5 토큰 연속성 (재로그인 없이 이관)

JWT는 서버가 따로 저장하지 않는 토큰이고, `sub`에 Users.Id가 들어 있다. 따라서 아래 두 조건을 지키면 **기존 사용자가 들고 있는 토큰(최대 7일)이 이관 후에도 그대로 유효하다**.

| 조건 | 방법 |
| --- | --- |
| Users.Id 보존 | `pg_dump`/`pg_restore`로 옮긴다. ID를 새로 매기는 방식(애플리케이션 레벨 복사)은 쓰지 않는다 |
| `Jwt__Key` 동일 | 새 환경에 같은 값을 등록한다 |

- 보안상 키를 바꾸고 싶으면 이관 시점에 바꿀 수 있다. 이 경우 모든 사용자가 한 번 다시 로그인한다. 웹은 401을 받으면 자동으로 로그인 화면으로 돌아가고(`api.js`의 `onExpired`), WinForms는 앱을 재시작하면 로그인 화면이 뜬다.
- 웹은 토큰을 `localStorage`에 저장하므로, **도메인(origin)이 바뀌면** 키가 같아도 저장된 토큰을 읽지 못해 다시 로그인해야 한다.

### 5.6 OAuth 진행 상태 저장소

- 단일 인스턴스로 운영하면 현재 메모리 방식을 유지한다. 이관 시점에 진행 중이던 Google 로그인(최대 10분)만 실패하고, 사용자가 다시 시도하면 된다.
- 인스턴스를 2대 이상으로 늘리면 DB 테이블로 옮긴다 (6장 M5, 선택).

## 6. 마이그레이션 단계

기존 `src/Migrations` 방식(`Migration { id, up, down }`)을 그대로 따른다. 번호는 기존 마지막(`20261103130000`) 뒤에 붙인다. 각 단계는 트랜잭션 하나로 실행되므로, 중간에 실패하면 그 단계 전체가 롤백된다.

| 순서 | ID (안) | 내용 | 대상 문제 | 되돌리기 |
| --- | --- | --- | --- | --- |
| M1 | `20261105120000_CaseInsensitiveUserEmail` | 중복 검사 → 앞뒤 공백 제거(대소문자 유지) → `LOWER(Email)` UNIQUE·CHECK | P1 | 제약조건 제거, 원래 공백은 백업 테이블에서 복원 |
| M2 | `20261105130000_AddForeignKeysAndCleanup` | 고아 행 백업·삭제 → FK 추가 → 반응 카운트 재계산 | P2, P3 | FK 제거, 백업에서 행 복원 |
| M3 | `20261105140000_AddReviewQueryIndexes` | 한줄평 조회 인덱스 (`(BookId, Page, CreatedAt)`, `(WriterId, CreatedAt)`, `UserBooks(BookId)`) | P4 | 인덱스 제거 |
| M4 | `20261105150000_AddReadingStatus` | 독서 상태 컬럼 + 백필 (**1.2.1.4 합의 후 적용**) | P7 | 컬럼 제거 |
| M5 | (선택) `AddOAuthStore` | OAuth state·교환 코드 테이블 | P5 | 테이블 제거 |

### M1. 이메일 대소문자 구분 없는 유일성

> 구현에서는 아래 `BTRIM("Email")` 대신 `REGEXP_REPLACE("Email", '^\s+|\s+$', '', 'g')`를 쓴다. `BTRIM`은 공백(' ')만 지우지만 앱의 `normalizeEmail()`(JS `trim()`)은 탭·개행도 지우므로, 둘이 다르면 중복 검사를 빠져나가거나 이관 후에도 로그인이 안 되는 계정이 생긴다. 중복 시 오류 메시지에는 이메일 대신 `Users.Id` 묶음만 출력한다 (서버 로그 개인정보 방지).

```sql
-- 1) 대소문자·공백만 다른 중복이 있으면 중단
DO $$
DECLARE dup text;
BEGIN
  SELECT string_agg(e, ', ') INTO dup FROM (
    SELECT LOWER(BTRIM("Email")) AS e FROM "Users"
    GROUP BY 1 HAVING COUNT(*) > 1
  ) d;
  IF dup IS NOT NULL THEN
    RAISE EXCEPTION '이메일 중복 계정이 있어 이관을 중단합니다: %', dup;
  END IF;
END $$;

-- 2) 앞뒤 공백이 있는 행만 백업 후 공백 제거 (대소문자는 그대로)
CREATE TABLE "_mig_backup_Users_Email" AS
  SELECT "Id", "Email" FROM "Users" WHERE "Email" <> BTRIM("Email");
UPDATE "Users" SET "Email" = BTRIM("Email") WHERE "Email" <> BTRIM("Email");

-- 3) 제약조건: 대소문자 구분 없는 유일성
CREATE UNIQUE INDEX "IX_Users_Email" ON "Users" (LOWER("Email"));
ALTER TABLE "Users" ADD CONSTRAINT "CK_Users_Email_Trimmed" CHECK ("Email" = BTRIM("Email"));
```

### M2. 고아 데이터 정리와 FK

```sql
-- 1) 고아 행 백업
CREATE TABLE "_mig_backup_UserBooks" AS
  SELECT ub.* FROM "UserBooks" ub
  WHERE NOT EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = ub."UserId")
     OR NOT EXISTS (SELECT 1 FROM "Books" b WHERE b."Id" = ub."BookId");
CREATE TABLE "_mig_backup_Reviews" AS
  SELECT r.* FROM "Reviews" r
  WHERE NOT EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = r."WriterId")
     OR NOT EXISTS (SELECT 1 FROM "Books" b WHERE b."Id" = r."BookId");
-- Reviews 삭제 시 CASCADE로 함께 지워질 반응도 보관
CREATE TABLE "_mig_backup_ReviewReactions" AS
  SELECT rr.* FROM "ReviewReactions" rr
  WHERE rr."ReviewId" IN (SELECT "Id" FROM "_mig_backup_Reviews");

-- 2) 삭제 (Reviews 삭제 시 ReviewReactions는 기존 FK CASCADE로 함께 삭제)
DELETE FROM "UserBooks" WHERE "Id" IN (SELECT "Id" FROM "_mig_backup_UserBooks");
DELETE FROM "Reviews"   WHERE "Id" IN (SELECT "Id" FROM "_mig_backup_Reviews");

-- 3) FK
ALTER TABLE "UserBooks" ADD CONSTRAINT "FK_UserBooks_Users_UserId"
  FOREIGN KEY ("UserId") REFERENCES "Users" ("Id") ON DELETE CASCADE;
ALTER TABLE "UserBooks" ADD CONSTRAINT "FK_UserBooks_Books_BookId"
  FOREIGN KEY ("BookId") REFERENCES "Books" ("Id") ON DELETE RESTRICT;
ALTER TABLE "Reviews" ADD CONSTRAINT "FK_Reviews_Users_WriterId"
  FOREIGN KEY ("WriterId") REFERENCES "Users" ("Id") ON DELETE CASCADE;
ALTER TABLE "Reviews" ADD CONSTRAINT "FK_Reviews_Books_BookId"
  FOREIGN KEY ("BookId") REFERENCES "Books" ("Id") ON DELETE RESTRICT;

-- 4) 반응 집계 컬럼을 실제 반응 수로 맞춤
UPDATE "Reviews" r SET
  "LikeCount"    = (SELECT COUNT(*) FROM "ReviewReactions" x WHERE x."ReviewId" = r."Id" AND x."Type" = 'like'),
  "EmpathyCount" = (SELECT COUNT(*) FROM "ReviewReactions" x WHERE x."ReviewId" = r."Id" AND x."Type" = 'empathy');
```

`UserBooks (UserId, BookId)` 유니크 인덱스가 UserId FK 조회에 쓰이므로 별도 인덱스는 필요 없다. `UserBooks.BookId`는 M3에서 인덱스를 추가한다.

### M3. 조회 인덱스

```sql
-- 스포일러 방지 조회: WHERE BookId = ? AND Page <= ? ORDER BY Page DESC, CreatedAt DESC
CREATE INDEX "IX_Reviews_BookId_Page_CreatedAt" ON "Reviews" ("BookId", "Page" DESC, "CreatedAt" DESC);
-- 내 한줄평 (/review/mine): WHERE WriterId = ? ORDER BY CreatedAt DESC, 사용자 FK
CREATE INDEX "IX_Reviews_WriterId_CreatedAt" ON "Reviews" ("WriterId", "CreatedAt" DESC);
-- 책 FK (책 삭제 시 RESTRICT 검사, 추천 집계)
CREATE INDEX "IX_UserBooks_BookId" ON "UserBooks" ("BookId");
```

현재 데이터 규모에서는 트랜잭션 안에서 일반 `CREATE INDEX`로 충분하다. 수십만 행 이상이 되면 `CREATE INDEX CONCURRENTLY`로 트랜잭션 밖에서 따로 실행한다.

### M4. 독서 상태 (1.2.1.4 합의 후)

1.2.1.4 문서가 제안한 값 `WANT_TO_READ | READING | FINISHED`를 기준으로 한 안이다. 백필 규칙은 프론트 담당자와 합의해서 확정한다 (D1).

```sql
ALTER TABLE "UserBooks" ADD "ReadingStatus" text NULL;

-- 기존 데이터 백필 (안): 진행도로 추정
UPDATE "UserBooks" ub SET "ReadingStatus" = CASE
  WHEN ub."CurrentPage" = 0 THEN 'WANT_TO_READ'
  WHEN b."TotalPages" > 0 AND ub."CurrentPage" >= b."TotalPages" THEN 'FINISHED'
  ELSE 'READING'
END
FROM "Books" b WHERE b."Id" = ub."BookId";

ALTER TABLE "UserBooks" ALTER COLUMN "ReadingStatus" SET NOT NULL;
ALTER TABLE "UserBooks" ALTER COLUMN "ReadingStatus" SET DEFAULT 'WANT_TO_READ';
ALTER TABLE "UserBooks" ADD CONSTRAINT "CK_UserBooks_ReadingStatus"
  CHECK ("ReadingStatus" IN ('WANT_TO_READ', 'READING', 'FINISHED'));
```

M2를 먼저 적용해 고아 행을 지워야 한다. 그렇지 않으면 `Books`와 조인되지 않는 행이 NULL로 남아 `SET NOT NULL`이 실패한다.

### M5. (선택) OAuth 저장소 DB화

다중 인스턴스로 운영할 때만 적용한다. 값은 메모리 방식과 같은 규칙(1회용, state 10분, 코드 1분)을 따른다.

```sql
CREATE TABLE "OAuthStates" (
  "State" text PRIMARY KEY,                -- 32바이트 난수 (base64url)
  "RedirectUri" text NOT NULL,
  "ClientState" text NULL,
  "ExpiresAt" timestamp with time zone NOT NULL
);
CREATE TABLE "OAuthCodes" (
  "Code" text PRIMARY KEY,
  "UserId" integer NOT NULL REFERENCES "Users" ("Id") ON DELETE CASCADE,
  "ExpiresAt" timestamp with time zone NOT NULL
);
-- 꺼내면서 삭제(1회용): DELETE ... WHERE "Code" = $1 AND "ExpiresAt" > now() RETURNING "UserId"
```

## 7. 실행 절차

### 7.1 사전 점검 (읽기 전용)

운영 DB에서 실행해 결과를 기록한다. 하나라도 문제가 나오면 이관 전에 처리한다.

`npm run build && npm run migrate:check` (`src/scripts/migrationPreflight.ts`)가 아래 C1~C7을 읽기 전용 트랜잭션으로 실행한다. 이메일은 출력하지 않고 `Users.Id`만 출력하며, C1(중복)·C2(bcrypt 아닌 해시)가 있으면 종료 코드 1로 끝난다. C6은 코드에 등록된 마이그레이션 중 적용 예정 목록과, 코드에 없는 이력까지 함께 보여준다.

```sql
-- C1. 이메일 중복 (M1 중단 원인)
SELECT LOWER(BTRIM("Email")) AS email, array_agg("Id" ORDER BY "Id") AS ids
FROM "Users" GROUP BY 1 HAVING COUNT(*) > 1;

-- C2. bcrypt 형식이 아닌 비밀번호 해시
SELECT "Id", "Email", LEFT("PasswordHash", 7) AS prefix
FROM "Users" WHERE "PasswordHash" IS NOT NULL
  AND "PasswordHash" !~ '^\$2[ab]\$\d{2}\$[./A-Za-z0-9]{53}$';

-- C3. 로그인 수단이 없는 계정 (비밀번호 없음 + 소셜 연결 없음)
SELECT u."Id", u."Email" FROM "Users" u
WHERE u."PasswordHash" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "UserLogins" l WHERE l."UserId" = u."Id");

-- C4. 고아 데이터 수 (M2에서 삭제될 행)
SELECT 'UserBooks' AS t, COUNT(*) FROM "UserBooks" ub
 WHERE NOT EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = ub."UserId")
    OR NOT EXISTS (SELECT 1 FROM "Books" b WHERE b."Id" = ub."BookId")
UNION ALL
SELECT 'Reviews', COUNT(*) FROM "Reviews" r
 WHERE NOT EXISTS (SELECT 1 FROM "Users" u WHERE u."Id" = r."WriterId")
    OR NOT EXISTS (SELECT 1 FROM "Books" b WHERE b."Id" = r."BookId");

-- C5. 반응 카운트 불일치 (M2에서 재계산될 행)
SELECT r."Id", r."LikeCount", r."EmpathyCount",
       COUNT(*) FILTER (WHERE x."Type" = 'like') AS likes,
       COUNT(*) FILTER (WHERE x."Type" = 'empathy') AS empathies
FROM "Reviews" r LEFT JOIN "ReviewReactions" x ON x."ReviewId" = r."Id"
GROUP BY r."Id"
HAVING r."LikeCount" <> COUNT(*) FILTER (WHERE x."Type" = 'like')
    OR r."EmpathyCount" <> COUNT(*) FILTER (WHERE x."Type" = 'empathy');

-- C6. 적용된 마이그레이션 확인 (5개여야 함)
SELECT "MigrationId" FROM "__EFMigrationsHistory" ORDER BY 1;

-- C7. 테이블별 행 수 (이관 후 비교 기준)
SELECT 'Users', COUNT(*) FROM "Users" UNION ALL SELECT 'Books', COUNT(*) FROM "Books"
UNION ALL SELECT 'UserBooks', COUNT(*) FROM "UserBooks" UNION ALL SELECT 'Reviews', COUNT(*) FROM "Reviews"
UNION ALL SELECT 'ReviewReactions', COUNT(*) FROM "ReviewReactions"
UNION ALL SELECT 'UserLogins', COUNT(*) FROM "UserLogins"
UNION ALL SELECT 'UserPreferredGenres', COUNT(*) FROM "UserPreferredGenres";
```

### 7.2 단계별 절차

```
[1] 백업          pg_dump -Fc 로 운영 DB 전체 백업 (복원 테스트까지 확인)
[2] 사전 점검     7.1 C1~C7 실행, 결과 기록, 문제 해결
[3] 리허설        백업을 스테이징 DB에 복원 → 새 마이그레이션 적용 → 8장 검증
[4] 쓰기 중단     서버 중지 (또는 점검 안내). 이관 중 가입·작성이 섞이지 않게 함
[5] 최종 백업     중단 직후 다시 pg_dump
[6] (DB 이전 시)  새 인스턴스에 pg_restore → 7.3 확인
[7] 적용          새 코드 배포 후 서버 1대만 시작 → 시작 시 마이그레이션 자동 적용
[8] 검증          8장 체크리스트
[9] 재개          나머지 인스턴스 시작, 서비스 재개
```

**[3] 리허설 자동화**: `npm run build` 후 아래 명령을 실행하면 일회용 DB를 새로 만들어 "마이그레이션 5개 + 문제 데이터"(중복 이메일, 대문자·탭 섞인 이메일, 옛 해시, 고아 책장·한줄평, 틀린 반응 수)를 재현한다. 그 위에서 사전 점검 → M1 중단 → 수동 정리 후 두 인스턴스 동시 적용 → 정제 결과·제약조건 → 로그인·가입·소셜 로그인 → 인덱스 사용 → `down` 복원·재적용까지 41개 항목을 확인하고, 끝나면 일회용 DB를 삭제한다. 기존 DB는 읽지도 쓰지도 않는다.

```
REHEARSAL_CONNECTION="Host=localhost;Port=5432;Database=postgres;Username=postgres;Password=..." npm run migrate:rehearsal
```

- CREATE DATABASE 권한이 있는 계정이 필요하다. 원격 서버는 기본 거부(`REHEARSAL_ALLOW_REMOTE=true`로 허용), `REHEARSAL_KEEP=true`면 일회용 DB를 남긴다.
- 운영 데이터 자체로 확인하려면 이 스크립트와 별개로 운영 백업을 스테이징 DB에 복원한 뒤 `npm run migrate:check` → `npm run migrate` → 8장 검증을 진행한다.

`migrate()`에 advisory lock이 적용됐으므로(9장) 여러 인스턴스가 동시에 떠도 마이그레이션은 한 번만 적용된다. 다만 [7]에서 새 버전을 1대만 먼저 띄워 검증하는 것은 그대로 권장한다.

**[4] 쓰기 중단 주의**: Render처럼 새 인스턴스가 뜬 뒤 기존 인스턴스를 내리는 무중단 배포에서는 배포 중에도 기존 서버가 요청을 받는다. 점검 공지 후 기존 서비스를 먼저 중지(Suspend)하거나, 최소한 사용자가 없는 시간대(D5)에 진행한다. 기존 코드는 새 스키마에서도 동작한다(가입 시 trim된 값을 저장하므로 CHECK를 통과하고, 조회도 `LOWER("Email")`로 해서 대소문자 차이로 로그인이 막히지 않음).

### 7.3 DB 인스턴스 이전 시 추가 확인

| 항목 | 방법 |
| --- | --- |
| 덤프 방식 | `pg_dump -Fc --no-owner --no-privileges` → `pg_restore --no-owner -d <새 DB>`. 클라우드 DB는 소유자·권한 이름이 다르므로 제외한다 |
| PostgreSQL 버전 | 새 서버 버전 ≥ 기존 버전 |
| ID 시퀀스 | `pg_dump`는 IDENTITY 시퀀스 값까지 복원한다. CSV 등 다른 방식으로 옮긴 경우에만 테이블마다 `SELECT setval(pg_get_serial_sequence('"Users"', 'Id'), (SELECT MAX("Id") FROM "Users"));` 실행 |
| 이력 테이블 | `__EFMigrationsHistory`가 함께 복원됐는지 확인 (C6) |
| 연결 문자열 | `ConnectionStrings__DefaultConnection`. 클라우드 DB는 보통 SSL이 필요하다: Npgsql 형식이면 `SSL Mode=Require`, URL 형식이면 `?sslmode=require` (`parseConnectionString()`이 둘 다 지원) |
| 환경변수 | `Jwt__Key`(5.5, 없으면 서버가 시작되지 않음. 기본 키로 대신 서명하지 않는다), `Google__*`(5.4), `Resend__*`, `Aladin__TtbKey`, `Kakao__RestApiKey`를 새 환경에 등록 |
| WinForms | `ApiClient.BaseUrl`이 코드에 고정(`https://sync-uvhf.onrender.com`)돼 있다. 서버 주소가 바뀌면 다시 빌드해 배포해야 한다 |

## 8. 검증 체크리스트

| No | 항목 | 기준 |
| --- | --- | --- |
| V1 | 행 수 | C7 결과와 비교. 차이는 M2에서 삭제한 고아 행 수(C4)와 정확히 같아야 한다 |
| V2 | 마이그레이션 이력 | `__EFMigrationsHistory`에 새 ID가 모두 기록됨 |
| V3 | 제약조건 | `\d "Users"`, `\d "Reviews"`, `\d "UserBooks"`로 인덱스·FK·CHECK 존재 확인 |
| V4 | 이메일 로그인 | 기존 테스트 계정(대문자 섞인 계정 포함)으로 웹·WinForms 로그인 성공 |
| V5 | 기존 토큰 | 이관 전에 발급한 토큰으로 `GET /api/mybooks` 200 (키를 유지한 경우) |
| V6 | Google 로그인 | 기존 연결 계정으로 로그인 시 같은 UserId로 들어옴 (책장 내용 동일) |
| V7 | 신규 가입 | 인증코드 발송 → 확인 → 가입 → 로그인. 대문자 섞인 이메일로 가입하면 입력한 대소문자 그대로 저장되고, 소문자로 입력해도 로그인됨 |
| V8 | 중복 가입 차단 | 이미 있는 이메일을 대소문자만 바꿔 가입 시도 → 거부 |
| V9 | 데이터 정합성 | C4, C5 재실행 결과 0건 |
| V10 | 핵심 기능 | 책장 조회, 진행도 저장, 한줄평 작성·조회(현재 페이지 이하), 반응 추가·취소 |
| V11 | 조회 성능 | `EXPLAIN` 결과 `/review/near` 쿼리가 `IX_Reviews_BookId_Page_CreatedAt`를 사용 |

## 9. 마이그레이션 실행기 개선안

| 항목 | 현재 | 개선안 |
| --- | --- | --- |
| 동시 실행 | **구현됨** | `migrate()` 시작 시 `pg_advisory_lock(20261105)`, 끝나면 `pg_advisory_unlock`. 다른 인스턴스는 잠금을 기다린 뒤 적용 이력을 다시 읽어 이미 적용된 것은 건너뛴다. 실패 시 오류 메시지에 마이그레이션 ID를 붙인다 |
| 실행 시점 | **구현됨** (`npm run migrate`, `src/scripts/migrate.ts`) | 운영에서는 `SKIP_DB_MIGRATIONS=true`로 두고, 배포 파이프라인(1.3.2.1)에서 `npm run migrate`를 먼저 실행하는 방식을 권장. 실패하면 배포 자체가 멈추고 기존 서버는 그대로 동작한다. 서버 시작 시 자동 적용은 기본 동작으로 유지 |
| 롤백 | `down`을 실행하는 코드 없음 | 데이터 정제(M1, M2)는 `down`으로 되돌릴 수 없으므로 **롤백 기본 수단은 백업 복원**으로 정한다. `down`은 스키마만 되돌리는 보조 수단으로 남긴다 |

## 10. 연계 코드 변경 및 결정 필요 사항

### 10.1 이관과 함께 필요한 코드 변경

| No | 변경 | 파일 | 이유 | 상태 |
| --- | --- | --- | --- | --- |
| C1 | 로그인 시 `LOWER("Email") = normalizeEmail(입력)`으로 조회 | `src/auth/Services/AuthService.ts` `login()` | 저장값은 대소문자를 유지하므로 양쪽을 소문자로 맞춰 비교해야 대소문자와 관계없이 로그인할 수 있다 | 완료 |
| C2 | 가입 시 UNIQUE 위반(23505)을 "이미 가입된 이메일입니다."로 변환. 소셜 로그인은 동시 요청으로 23505가 나면 한 번 다시 조회 | 같은 파일 `register()`, `findOrCreateSocialUser()` | 동시 가입·동시 소셜 로그인 경쟁 시 500 대신 정상 처리 | 완료 |
| C3 | 새 마이그레이션 파일 추가, `index.ts` 배열에 등록 | `src/Migrations/` | M1~M4 | M1~M3 완료, M4 보류 |
| C4 | `migrate()`에 advisory lock 추가, `migrate` 실행 스크립트 분리 | `src/Data/AppDbContext.ts`, `src/scripts/migrate.ts`, `package.json` | 9장 | 완료 |
| C5 | (M4 적용 시) `UserBook` 엔티티, `MyBookDto`, `USER_BOOK_COLUMNS`에 상태 필드 추가 | `src/Data`, `src/books` | 1.2.1.4 연동 | 보류 (D1) |
| C6 | (M5 적용 시) `OAuthStateStore`를 DB 구현으로 교체 | `src/auth/Services/OAuthStateStore.ts` | 다중 인스턴스 | 보류 (D4) |
| C7 | 이메일 조회를 모두 `LOWER("Email") = $1`로 통일하고, 가입·소셜 가입 시 입력한 대소문자 그대로(trim만) 저장 | `AuthService.ts`, `EmailVerificationService.ts` | `IX_Users_Email`이 `LOWER("Email")` 식 인덱스라서 같은 식으로 비교하면 인덱스를 사용한다 | 완료 |
| C8 | `Jwt:Key`가 없을 때 하드코딩된 기본 키로 서명하던 대체 동작 제거 | `AuthService.ts` `buildAuthResponse()` | 새 환경에 키 등록을 빠뜨렸을 때 공개된 키로 토큰이 발급되지 않게 한다 | 완료 |
| C9 | 사전 점검 스크립트 (`npm run migrate:check`) | `src/scripts/migrationPreflight.ts` | 7.1 | 완료 |

### 10.2 결정 필요 사항

| No | 항목 | 선택지 | 제안 | 협의 대상 |
| --- | --- | --- | --- | --- |
| D1 | 기존 책장 데이터의 독서 상태 기본값 | (a) 진행도로 추정 (M4 안) (b) 전부 `READING` (c) 전부 `WANT_TO_READ` | (a). 0페이지는 아직 시작 전, 끝까지 읽었으면 완독으로 보는 것이 사용자 기대와 가장 가깝다. 사용자가 나중에 직접 바꿀 수 있다 | 1.2.1.4 담당 |
| D2 | 이관 시 `Jwt__Key` 교체 여부 | 유지 / 교체 | 유지 (재로그인 없음). 키가 유출됐을 가능성이 있을 때만 교체 | 하성연 |
| D3 | 해시를 검증할 수 없는 계정 처리 | Google 로그인으로 연결 안내 / 비밀번호 재설정 기능 추가 / 수동 처리 | 사전 점검 C2 결과가 0건이면 결정 불필요. 1건 이상이면 비밀번호 재설정 기능을 별도 WBS로 제안 | 팀 |
| D4 | 운영 인스턴스 수 | 1대 / 2대 이상 | 1대로 시작하고 M5는 보류. 늘릴 때 M5와 C6을 함께 적용 | 하성연 (1.3.2.1) |
| D5 | 이관 점검 시간 | — | 사용자가 가장 적은 시간대에 30분 이내 (데이터 규모상 실제 작업은 수 분 예상) | 팀 |
