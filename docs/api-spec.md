# FE-BE 및 외부 도서 검색 API 연동 규격

- WBS ID: 1.1.1.3
- 담당자: 하성연
- 작성일: 2026-10-30
- 기준: `main` 백엔드(Node.js + Express, 5da44e7), `frontend` 브랜치 `frontend/src/api.js`(19be7e4)
- 백엔드 프레임워크: **Express 유지** (2026-10-30 결정, WBS의 NestJS 전환 계획 대체)

현재 코드에 구현된 규격을 정리한 문서이다. 변경이 필요한 부분은 [8. 규격 이슈 및 후속 작업](#8-규격-이슈-및-후속-작업)에 따로 모았다.

## 1. 공통 규칙

### 1.1 기본

| 항목 | 규칙 |
| --- | --- |
| Base URL | 같은 서버의 `/api` (프론트 빌드 결과는 `wwwroot`에서 함께 서빙) |
| 기본 포트 | `8080` (환경변수 `PORT`) |
| 요청 본문 | `Content-Type: application/json` 필수. 없으면 `415` |
| 필드 이름 | camelCase. 요청 키는 대소문자를 구분하지 않음 (`isbn13` = `ISBN13`) |
| 정수 필드 | 숫자 또는 숫자 문자열 허용 (`5`, `"5"`) |
| 필수 문자열 | 빈 문자열·공백만 있는 값은 누락으로 처리 |
| 날짜 | ISO 8601 문자열, 시간대 포함 (예: `2026-10-30T03:12:45.123Z`) |
| API 문서 | Swagger UI `/swagger`, JSON `/swagger/v1/swagger.json` |

### 1.2 인증

- 로그인·회원가입 응답의 `accessToken`(JWT, HS256, **유효기간 7일**)을 저장한다.
- 인증이 필요한 API는 `Authorization: Bearer <accessToken>` 헤더를 보낸다.
- 토큰이 없거나 만료·위조된 경우 `401` + `WWW-Authenticate: Bearer`, **본문 없음**.
- 프론트는 토큰을 가진 상태에서 `401`을 받으면 세션을 지우고 로그인 화면으로 보낸다 (`api.js`의 `onExpired`).

### 1.3 오류 응답 형식

오류 응답은 아래 세 가지 형식이 있다. 프론트는 `message` → `errors` → `title` 순으로 메시지를 꺼내 쓴다.

**① 일반 오류** (서비스 검증 실패 등)

```json
{ "message": "읽기 전과 읽는 중인 책은 합쳐서 최대 3권까지 담을 수 있습니다." }
```

**② 요청 형식 오류** (필수 필드 누락, 타입 불일치, 잘못된 JSON) — `application/problem+json`

```json
{
  "type": "https://tools.ietf.org/html/rfc9110#section-15.5.1",
  "title": "One or more validation errors occurred.",
  "status": 400,
  "errors": { "Isbn13": ["The Isbn13 field is required."] },
  "traceId": "00-...-...-00"
}
```

**③ 인증 실패** — `401`, 본문 없음 (1.2 참고)

### 1.4 상태 코드

| 코드 | 의미 |
| --- | --- |
| 200 | 성공 (생성 포함, 201은 도서 직접 등록에서만 사용) |
| 201 | 도서 직접 등록으로 새 책 생성 (`POST /api/library/books`) |
| 204 | 성공, 본문 없음 (삭제) |
| 400 | 형식 오류 또는 비즈니스 규칙 위반 (찾을 수 없음·중복도 현재는 400) |
| 401 | 인증 필요 / 로그인 실패 |
| 403 | 권한 없음 (남이 쓴 한줄평 수정·삭제) |
| 404 | 조회 대상 없음 (`/library/lookup`, `/review/closest`, 한줄평 수정·삭제·반응) |
| 415 | `Content-Type`이 JSON이 아님 |
| 429 | 인증코드 재발송 대기 시간 미경과 / 도서 직접 등록 하루 한도 초과 |
| 502 | 외부 도서 API 오류 (재시도 후에도 실패, 응답 해석 불가) |
| 503 | Google 로그인 미설정 |
| 504 | 외부 도서 API 응답 지연 (재시도 후에도 시간 초과) |

## 2. 데이터 타입

```ts
// 사용자
interface UserDto { id: number; name: string; email: string; createdAt: string; }
interface AuthResponse { user: UserDto; accessToken: string; }

// 외부(카카오 검색 / 카카오+국립중앙도서관 단건 조회) 결과 — DB 등록 전
interface BookSearchResultDto {
  title: string; author: string; publisher: string;
  totalPages: number;   // 검색(/search)에서는 항상 0, 단건 조회(/lookup)에서만 실제 값
  isbn13: string;       // 책장 추가 시 키. ISBN이 없는 책은 "" (추가 불가)
  cover: string;        // 표지 이미지 URL
  category: string;     // 분류 원문 (예: "KDC 813.7"). 검색 결과·정보 없음은 ""
  genre: string;        // 장르 (예: "소설", 7.1 참고). 검색 결과·정보 없음은 ""
}

// DB에 등록된 책
interface BookDto { id: number; title: string; author: string; totalPages: number; createdAt: string; }

// 내 책장 항목
interface MyBookDto {
  bookId: number; title: string; author: string;
  totalPages: number;            // 0이면 페이지 수 모름
  cover: string | null; publisher: string | null; isbn13: string | null;
  currentPage: number;           // 0부터 시작
  completedManually: boolean; // 직접 완독 표시
  activeStatusOverride: "NotStarted" | "Reading" | null; // 직접 선택한 진행 중 상태
  status: "NotStarted" | "Reading" | "Completed"; // 직접 완독 표시와 페이지로 계산한 독서 상태
  addedAt: string;
}

// 읽고 싶은 책 (책 좋아요)
interface LikedBookDto {
  bookId: number; title: string; author: string; totalPages: number;
  cover: string | null; publisher: string | null; isbn13: string | null;
  likedAt: string;
  inShelf: boolean;   // 내 책장에도 담겨 있는지
}

// 한줄평
type ReactionType = "like" | "empathy";   // 좋아요 / 공감
interface ReviewDto {
  id: number; bookId: number; writerId: number; page: number; content: string; createdAt: string;
  likeCount: number; empathyCount: number;
  myReactions: ReactionType[];   // 조회한 사용자가 누른 반응 (작성 직후에는 [])
}
interface MyReviewDto {
  id: number; bookId: number; bookTitle: string; cover: string | null; page: number; content: string; createdAt: string;
  likeCount: number; empathyCount: number;
}
interface ReactionSummaryDto { reviewId: number; likeCount: number; empathyCount: number; myReactions: ReactionType[]; }
```

## 3. 인증 API

### 3.1 이메일 인증 → 회원가입 흐름

```
POST /api/auth/email/send-code  →  (메일로 6자리 코드)  →  POST /api/auth/email/verify  →  POST /api/auth/register
```

| Method | Path | 인증 | 요청 | 응답 |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/email/send-code` | - | `{ email }` | `200 { message, expiresInSeconds: 300 }` |
| POST | `/api/auth/email/verify` | - | `{ email, code }` | `200 { message }` |
| POST | `/api/auth/register` | - | `{ name, email, password, passwordConfirm }` | `200 AuthResponse` |
| POST | `/api/auth/login` | - | `{ email, password }` | `200 AuthResponse` |

규칙
- 이메일은 앞뒤 공백 제거 후 소문자로 정규화한다.
- 인증코드: 6자리 숫자, **5분** 유효, **5회** 틀리면 무효, 재발송은 **60초**에 한 번.
- 인증 완료 후 **30분 안에** 회원가입해야 한다. 가입하면 인증 기록은 소모된다.
- 회원가입 성공 시 바로 로그인 상태가 된다 (`AuthResponse` 반환).

주요 오류

| API | 코드 | message |
| --- | --- | --- |
| send-code | 400 | 올바른 이메일 형식이 아닙니다. / 이미 가입된 이메일입니다. |
| send-code | 429 | `N초 후에 다시 요청해주세요.` |
| send-code | 502 | 인증 메일을 보내지 못했습니다… (메일 서비스 오류. 원인은 서버 로그 `[메일 발송 실패]`) |
| verify | 400 | 인증코드가 만료되었거나 존재하지 않습니다… / 인증 시도 횟수를 초과했습니다… / 남은 횟수 안내 |
| register | 400 | 비밀번호 확인이 일치하지 않습니다. / 이미 가입된 이메일입니다. / 이메일 인증이 필요합니다… |
| login | 401 | 이메일 또는 비밀번호가 올바르지 않습니다. |

### 3.2 Google 로그인 (웹 리디렉트)

| Method | Path | 설명 |
| --- | --- | --- |
| GET | `/api/auth/oauth/google/start?redirect_uri=&state=` | 웹에서 이 주소로 이동. Google 로그인 페이지로 302 |
| GET | `/api/auth/oauth/google/callback` | Google이 호출. 처리 후 `redirect_uri?code=&state=` 로 302 |
| POST | `/api/auth/oauth/exchange` | `{ code }` → `200 AuthResponse` |

- `redirect_uri` 허용 범위 (그 외는 `400`):
  - 서버 자신 (`Google__RedirectUri`와 같은 origin) — 프론트를 `wwwroot`에서 같이 서빙하는 배포 구성
  - 환경변수 `OAuth__AllowedRedirectOrigins`에 쉼표로 등록한 origin — 프론트를 따로 배포하는 경우
  - 로컬 개발용 `http://localhost`, `http://127.0.0.1`, `http://[::1]` (포트 무관, Vite 개발 서버 포함)
- 웹은 `start` 호출 전에 `state`를 만들어 저장해 두고, 돌아왔을 때 같은 값인지 확인한다.
- 교환 코드는 1회용, **1분** 유효. 시작 요청(state)은 10분 유효.
- 실패 시 `redirect_uri?error=...&state=...` 로 돌아온다. `error`: Google이 준 오류 코드, `unverified_email`, `server_error`.
- 서버에 Google 설정이 없으면 `start`가 `503`.

#### 웹 연동 흐름

```
[로그인 화면] Google 버튼 클릭
  1. state = 임의 문자열 (crypto.randomUUID 등) → sessionStorage에 저장
  2. location.href = /api/auth/oauth/google/start?redirect_uri=<origin>/&state=<state>   ※ fetch 아님, 페이지 이동
        ↓ (Google 로그인)
[앱 첫 화면] <origin>/?code=...&state=...  또는  <origin>/?error=...&state=...
  3. 주소의 state === sessionStorage의 state 확인 (다르면 무시하고 오류 안내)
  4. code가 있으면 POST /api/auth/oauth/exchange { code } → AuthResponse → 세션 저장
  5. history.replaceState로 주소창의 code/state/error 제거, sessionStorage의 state 삭제
```

`error` 값

| 값 | 의미 | 안내 예시 |
| --- | --- | --- |
| `access_denied` | 사용자가 Google 로그인 화면에서 취소 (Google이 주는 값) | Google 로그인이 취소되었습니다. |
| `unverified_email` | 이메일 인증이 안 된 Google 계정 | 이메일 인증이 완료된 Google 계정만 사용할 수 있습니다. |
| `server_error` | 서버에서 Google 계정 처리 실패 | 로그인 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요. |
| 그 외 | Google이 준 기타 오류 코드 | 로그인에 실패했습니다. |

- `exchange`가 `401`이면 코드가 만료(1분)되었거나 이미 사용된 것 → 다시 로그인 안내.
- 시작한 브라우저와 콜백 받은 브라우저가 다르거나 10분이 지나면, 서버가 `redirect_uri`로 돌려보내지 않고 **콜백 주소에서 텍스트 오류(400)를 직접 보여준다**.

#### 로컬 개발 설정

프론트 개발 서버(Vite `:5173`)는 `/api`를 백엔드(`:8080`)로 프록시한다. 로그인 시작(`start`)과 콜백(`callback`)이 **같은 주소**에서 일어나야 서버가 확인용 쿠키(`sync_oauth_state`)를 받을 수 있으므로, 로컬에서는 콜백도 5173을 거치게 설정한다.

| 실행 방식 | `Google__RedirectUri` (백엔드 `.env`) | 프론트 접속 주소 |
| --- | --- | --- |
| Vite 개발 서버 | `http://localhost:5173/api/auth/oauth/google/callback` | `http://localhost:5173` |
| 빌드 후 백엔드에서 서빙 (`npm start`) | `http://localhost:8080/api/auth/oauth/google/callback` | `http://localhost:8080` |
| 배포 | `https://<도메인>/api/auth/oauth/google/callback` | `https://<도메인>` |

- 사용하는 `Google__RedirectUri` 값은 모두 Google Cloud Console의 "승인된 리디렉션 URI"에 등록해야 한다.
- `localhost`와 `127.0.0.1`은 브라우저에서 서로 다른 주소로 취급된다. 접속 주소와 `Google__RedirectUri`의 호스트를 똑같이 맞춘다.
  - Vite는 `127.0.0.1:5173`에 뜨지만 `http://localhost:5173`으로 접속해도 된다. Google 콘솔 등록이 쉬운 `localhost`로 통일한다.
- OAuth 동의 화면이 테스트 모드면 콘솔에 등록한 테스트 사용자만 로그인할 수 있다.

## 4. 도서 API

### 4.1 도서 검색 (외부 API 경유)

| Method | Path | 인증 | 요청 | 응답 |
| --- | --- | --- | --- | --- |
| GET | `/api/library/search?keyword=` | - | 제목 키워드 | `200 BookSearchResultDto[]` (최대 20건, 카카오) |
| GET | `/api/library/lookup?isbn=` | - | ISBN13 | `200 BookSearchResultDto` / `404` (카카오 + 국립중앙도서관) |
| GET | `/api/library?searchKeyword=&sortBy=` | - | 선택 | `200 BookDto[]` (우리 DB 기준) |

- `keyword`, `isbn`이 비어 있으면 `400 { message }`.
- 검색 결과가 없으면 빈 배열 `[]`.
- 외부 API 호출 실패 시 `502 { message }`, 응답 지연 시 `504 { message }`. 책장 추가(`POST /api/mybooks`)도 단건 조회를 거치므로 같은 코드가 올 수 있다. 재시도 규칙은 6.5 참고.

### 4.1.1 도서 직접 등록

검색에 나오지 않는 책을 사용자가 직접 등록한다. 인증 필요.

| Method | Path | 요청 | 응답 |
| --- | --- | --- | --- |
| POST | `/api/library/books` | `RegisterBookDto` | `201 RegisteredBookDto` (새로 등록) / `200 RegisteredBookDto` (이미 있던 책) |

요청 `RegisterBookDto`

| 필드 | 필수 | 규칙 |
| --- | --- | --- |
| `title` | O | 1~200자 |
| `author` | O | 1~100자 |
| `totalPages` | O | 1~19999 정수 |
| `isbn13` | O | 978/979로 시작하는 13자리, 끝자리 검증 숫자 일치. 하이픈·공백은 빼고 저장 |
| `publisher` | - | 0~100자 |
| `cover` | - | `https://` 이미지 주소, 500자 이하 |
| `genre` | - | `총류, 철학·심리, 종교, 사회과학, 자연과학, 기술·공학, 예술, 언어, 문학, 역사·지리, 시, 희곡, 소설, 에세이, 경제·경영` 중 하나 |

응답 `RegisteredBookDto`: `{ bookId, title, author, publisher, totalPages, isbn13, cover, genre, source }`

| `source` | 상태 | 의미 |
| --- | --- | --- |
| `manual` | 201 | 입력한 정보로 새로 등록. 등록자(`Books.RegisteredBy`)를 기록 |
| `external` | 201 | 외부 도서 API에 있는 ISBN → 입력값 대신 공식 정보로 등록 |
| `existing` | 200 | 이미 DB에 있는 책 → 기존 정보를 그대로 반환 (덮어쓰지 않음) |

등록 후 책장에 넣으려면 응답의 `isbn13`으로 `POST /api/mybooks`를 호출한다.

**비정상 데이터 검증** — `Books`는 모든 사용자가 같이 쓰는 데이터라 이상한 값은 고치지 않고 거부한다. 문자열은 앞뒤·연속 공백 정리와 유니코드 NFC 정규화만 한다.

| 거부 대상 | 이유 |
| --- | --- |
| `<`, `>` | 저장형 XSS |
| 줄바꿈·탭 등 제어 문자 | 로그 위조, 화면 깨짐 |
| 보이지 않는 문자(0폭 공백 등)·글자 방향 바꾸는 문자 | 같은 제목처럼 보이는 위장 데이터, 표시 순서 조작 |
| 글자·숫자가 하나도 없는 값, 같은 글자 20번 이상 반복 | 무의미한 스팸 입력 |
| `https` 아닌 표지 주소(`javascript:`, `data:`, `http:`), 계정 정보가 들어간 주소 | 스크립트 실행, 혼합 콘텐츠 |
| 문자열 자리에 숫자·배열·객체, 숫자 자리에 문자 | 타입 혼동 (바인딩 단계 400) |

- 오류는 `400 { message, errors: { 필드: [메시지] } }`. 틀린 필드를 모두 알려준다. 정의되지 않은 필드(`registeredBy`, `__proto__` 등)는 무시한다.
- 같은 사용자의 직접 등록(`source = manual`)은 24시간에 5권까지. 넘으면 `429 { message }`.
- 외부 도서 API 확인이 실패하면(502/504, 키 미설정) 등록하지 않는다. 실제 책의 ISBN에 가짜 정보를 붙이는 것을 막기 위함.
- 동시에 같은 ISBN을 등록하면 먼저 들어간 책을 `200 source=existing`으로 반환한다.

### 4.2 내 책장

모두 인증 필요.

| Method | Path | 요청 | 응답 |
| --- | --- | --- | --- |
| GET | `/api/mybooks` | - | `200 MyBookDto[]` (추가한 최신순) |
| POST | `/api/mybooks` | `{ isbn13 }` | `200 MyBookDto` |
| DELETE | `/api/mybooks/{bookId}` | - | `204` |
| PATCH | `/api/mybooks/{bookId}/page` | `{ currentPage }` | `200 MyBookDto` |
| PUT | `/api/mybooks/{bookId}/completion` | `{ completed: boolean }` | `200 MyBookDto` |
| PUT, `/api/mybooks/{bookId}/status`, `{ status }`, `200 MyBookDto` |

규칙
- 책장은 사용자당 **읽기 전과 읽는 중을 합쳐 최대 3권**. 완독한 책은 한도에서 제외한다.
- 책장 추가 시 DB에 없는 책이면 카카오(제목·저자·표지)와 국립중앙도서관(페이지 수·장르)을 함께 조회해 `Books`에 저장한다 (ISBN13 기준 중복 제거). 국립중앙도서관이 실패하거나 키가 없으면 `totalPages=0`, 장르 없이 저장하고 나중에 보정 스크립트로 채운다 (7.1). 카카오 장애는 그대로 502/504.
- `currentPage`는 0 이상, `totalPages`가 0보다 크면 그 이하. 완독한 책을 읽기 전이나 읽는 중으로 되돌릴 때도 한도를 적용한다.
- `status`는 응답마다 계산한다. 직접 완독 표시나 직접 선택한 읽기 상태가 있으면 우선 적용한다. 그 외에는 `currentPage`가 0이면 `NotStarted`(읽기 전), `totalPages`가 0보다 크고 `currentPage >= totalPages`면 `Completed`, 나머지는 `Reading`(읽는 중)이다.
- 전체 페이지 수를 모르는 책은 읽기 전, 읽는 중, 완독을 직접 선택할 수 있다. 현재 페이지는 유지한다. 진행도를 저장하면 직접 선택한 읽기 전·읽는 중 표시는 페이지 기준으로 다시 계산되고, 직접 완독 표시는 상태를 바꿀 때까지 유지된다. 완독에서 읽기 전 또는 읽는 중으로 바꾸면 3권 한도를 확인한다.

주요 오류 (모두 `400 { message }`)
- 읽기 전과 읽는 중인 책은 합쳐서 최대 3권까지 담을 수 있습니다.
- 이미 위시리스트에 등록된 책입니다.
- 해당 책 정보를 찾을 수 없습니다. (카카오·국립중앙도서관 모두 없음)
- 위시리스트에 없는 책입니다.
- 페이지는 0 이상이어야 합니다. / 페이지는 총 페이지 수(N)를 넘을 수 없습니다.

### 4.3 읽고 싶은 책 (책 좋아요)

모두 인증 필요.

| Method | Path | 요청 | 응답 |
| --- | --- | --- | --- |
| GET | `/api/likes` | - | `200 LikedBookDto[]` (좋아요한 최신순) |
| POST | `/api/likes` | `{ isbn13 }` | `200 LikedBookDto` |
| DELETE | `/api/likes/{bookId}` | - | `204` |

규칙
- 책장(`/api/mybooks`, 읽기 전과 읽는 중 합계 최대 3권)과 **별개의 목록**이며 개수 제한이 없다. 같은 책을 책장과 읽고 싶은 책에 동시에 둘 수 있다.
- 좋아요는 검색 결과에서 누르므로 `isbn13`으로 요청한다. DB에 없는 책은 책장 추가와 같은 방식(알라딘 → 카카오)으로 `Books`에 저장한다.
- 반복해도 결과가 같다: 이미 좋아요한 책에 POST하면 기존 항목을, 좋아요하지 않은 책에 DELETE하면 그대로 `204`를 돌려준다.

주요 오류
- `400` ISBN13이 필요합니다. / 해당 책 정보를 찾을 수 없습니다.
- 알라딘 장애(502/504)나 키 미설정(400)은 책장 추가와 동일하게 그대로 돌려준다.

## 5. 한줄평 API

모두 인증 필요.

| Method | Path | 요청 | 응답 |
| --- | --- | --- | --- |
| POST | `/api/review` | `{ bookId, page, content }` | `200 ReviewDto` |
| PATCH | `/api/review/{reviewId}` | `{ page, content }` | `200 ReviewDto` / `403` / `404` |
| DELETE | `/api/review/{reviewId}` | - | `204` / `403` / `404` |
| GET | `/api/review/near?bookId=&currentPage=&take=5` | - | `200 ReviewDto[]` |
| GET | `/api/review/spoilers?bookId=` | - | `200 { id, page }[]` (최대 5개) |
| POST | `/api/review/{reviewId}/reveal` | `{ confirmed: true }` | `200 ReviewDto` / `400` / `404` |
| GET | `/api/review/closest?bookId=&currentPage=` | - | `200 ReviewDto` / `404` |
| GET | `/api/review/timeline?bookId=&currentPage=` | - | `200 ReviewDto[]` (개수 제한 없음) |
| GET | `/api/review/mine` | - | `200 MyReviewDto[]` (작성 최신순) |
| PUT | `/api/review/{reviewId}/reactions/{type}` | - | `200 ReactionSummaryDto` / `404` |
| DELETE | `/api/review/{reviewId}/reactions/{type}` | - | `200 ReactionSummaryDto` / `404` |

규칙 (스포일러 방지)
- 기본 조회: 같은 책에서 `page <= currentPage`인 한줄평만, **페이지 내림차순 → 작성 최신순**.
- 스포일러 목록은 내 책장에 저장한 페이지 이후의 한줄평을 **페이지 오름차순 → 작성 최신순**으로 최대 5개 반환한다. 응답에는 ID와 페이지가 포함된다.
- 웹에서 스포일러 보기 모달에 동의한 뒤 본문을 요청한다. 열람 API는 `confirmed: true`와 책장 보유 여부를 확인한다.
- `take`가 0 이하면 5로 처리.
- 작성: 내 책장에 있는 책만, `1 <= page <= 내 currentPage`, `totalPages`가 있으면 그 이하.

### 5.0 한줄평 수정 · 삭제

- **작성자 본인만** 할 수 있다. 남이 쓴 한줄평이면 `403 { message: "내가 쓴 한줄평만 수정할 수 있습니다." }` (삭제는 "삭제할 수 있습니다.").
- 없는 한줄평이면 `404 { message: "한줄평을 찾을 수 없습니다." }`.
- 수정: `page`와 `content`를 함께 보낸다 (책은 바꿀 수 없음). 내용은 앞뒤 공백을 지우고 저장하며 빈 내용은 `400`.
  - 페이지를 **바꾸면** 작성과 같은 규칙으로 검증한다 (내 책장에 있는 책, `1 <= page <= 내 currentPage`, `totalPages` 이하).
  - 페이지를 그대로 두면 페이지 검증을 하지 않는다. 책장에서 책을 뺀 뒤에도 내용은 고칠 수 있다.
  - 작성 시각(`createdAt`)은 바뀌지 않는다.
- 삭제: 그 한줄평에 달린 좋아요·공감 기록(`ReviewReactions`)도 함께 지워진다 (FK `ON DELETE CASCADE`).
- 웹: 책 상세의 한줄평 목록에서는 내가 쓴 것에만, 감상 기록 화면에서는 모든 카드에 `수정`/`삭제` 버튼이 보인다. 삭제는 확인창을 거친다.

주요 오류 (모두 `400 { message }`)
- 한줄평 내용을 입력해주세요. / 페이지는 1 이상이어야 합니다.
- 위시리스트에 등록된 책에만 한줄평을 작성할 수 있습니다.
- 현재 페이지(N)보다 뒤의 페이지에는 작성할 수 없습니다. 먼저 진행도를 갱신해주세요.

### 5.1 반응 (좋아요 / 공감)

- `type`은 `like`(좋아요) 또는 `empathy`(공감). 그 외는 `400`.
- `PUT`은 반응 추가, `DELETE`는 취소. 이미 누른 반응을 다시 `PUT`하거나 누르지 않은 반응을 `DELETE`해도 오류 없이 현재 상태를 돌려준다. 프론트는 버튼 상태에 맞춰 둘 중 하나만 보내면 된다.
- 한 사용자가 한 한줄평에 좋아요와 공감을 둘 다 누를 수 있다 (종류별 1회).
- 응답의 `likeCount`, `empathyCount`는 반영 직후의 최신 값이므로 화면 카운트를 이 값으로 바꾸면 된다. 목록 API(`near`, `closest`, `timeline`, `mine`)에도 같은 카운트가 들어 있다.
- 저장: `ReviewReactions`(누가 어떤 반응을 했는지, `ReviewId+UserId+Type` 유일)에 기록하고, 같은 SQL 문 안에서 `Reviews.LikeCount`/`EmpathyCount`를 증감한다. 동시에 눌러도 카운트와 기록이 어긋나지 않는다.

주요 오류
- `400` 반응 종류는 like 또는 empathy만 가능합니다.
- `400` 내가 쓴 한줄평에는 반응할 수 없습니다. (`PUT`만)
- `404` 한줄평을 찾을 수 없습니다.

## 6. 외부 도서 API (카카오 + 국립중앙도서관)

검색과 기본 정보는 **카카오**, 페이지 수와 장르는 **국립중앙도서관 ISBN 서지정보**로 채운다. 카카오 책 검색 API는 페이지 수·분류를 주지 않기 때문이다.

> 알라딘 OpenAPI는 종료되었다. 2026-11-03 실제 키로 호출하면 `errorCode=999 www.aladin.co.kr 도메인을 통한 OpenAPI서비스는 종료되었습니다.`가 오며 `aladin.co.kr`, `ttb.aladin.co.kr`도 같다. 알라딘 연동 코드와 `Aladin__TtbKey`는 제거했다.

### 6.1 설정

- 카카오: 환경변수 `Kakao__RestApiKey` (Kakao Developers 앱의 REST API 키). 요청 헤더 `Authorization: KakaoAK {키}`. 없으면 검색·단건 조회·새 책 추가 시 `400 { message: "카카오 REST API 키가 설정되지 않았습니다…" }`.
- 국립중앙도서관: 환경변수 `Nl__CertKey` (nl.go.kr Open API 인증키). **선택**. 없으면 호출하지 않고 페이지 수 0·장르 없이 진행한다.

### 6.2 호출 규격

| 용도 | 외부 API | 주요 파라미터 | 우리 API |
| --- | --- | --- | --- |
| 제목 검색 | 카카오 `GET dapi.kakao.com/v3/search/book` | `query`, `target=title`, `size=20` | `/api/library/search` |
| ISBN 단건 조회 (기본 정보) | 카카오 `GET dapi.kakao.com/v3/search/book` | `query={ISBN13}`, `target=isbn`, `size=1` | `/api/library/lookup`, 책장 추가 |
| ISBN 단건 조회 (페이지 수·분류) | 국립중앙도서관 `GET www.nl.go.kr/seoji/SearchApi.do` | `cert_key`, `result_style=json`, `page_no=1`, `page_size=10`, `isbn` | `/api/library/lookup`, 책장 추가, 보정 스크립트 |

- 두 단건 조회는 동시에 호출한다.
- 국립중앙도서관 `isbn`은 앞부분 일치 검색이라 결과 중 `EA_ISBN`이 요청과 정확히 같은 것만 쓴다.
- 국립중앙도서관 오류는 HTTP 200 + `{ "RESULT": "ERROR", "ERR_CODE": "011", "ERR_MESSAGE": "유효하지 않은 인증키 값입니다." }` 형식이다 (실제 응답으로 확인). 코드: `010` 키 없음, `011` 키 오류, `012` 필수값 없음, `013` 페이지 크기 초과, `000` 시스템 오류.

### 6.3 필드 매핑

카카오 (`/search`, 단건 조회의 기본 정보)

| 카카오 응답 | 우리 필드 | 비고 |
| --- | --- | --- |
| `documents[].title` | `title` | 없으면 `""` |
| `documents[].authors` | `author` | 배열을 `", "`로 연결 |
| `documents[].publisher` | `publisher` | 없으면 `""` |
| `documents[].isbn` | `isbn13` | `"ISBN10 ISBN13"` 공백 구분. ISBN13 우선, ISBN10만 있으면 ISBN13으로 변환, 둘 다 없으면 `""` |
| `documents[].thumbnail` | `cover` | 없으면 `""` |
| - | `totalPages`, `category`, `genre` | 검색 결과에서는 항상 `0`, `""`, `""` |

국립중앙도서관 (단건 조회의 페이지 수·분류)

| 서지정보 응답 (`docs[]`) | 우리 필드 | 비고 |
| --- | --- | --- |
| `PAGE` | `totalPages` | 쪽수 문자열에서 숫자 추출 (`"304 p."` → 304). 없거나 20000 이상이면 0 |
| `KDC` | `category`, `genre` | `category`는 `"KDC 813.7"`, `genre`는 7.1 규칙 |
| `TITLE`, `AUTHOR`, `PUBLISHER`, `TITLE_URL` | `title`, `author`, `publisher`, `cover` | 카카오에 값이 없을 때만 사용 |

### 6.4 처리 흐름

```
[검색 화면] keyword ──> GET /api/library/search ──> 카카오 책 검색 ──> BookSearchResultDto[] (totalPages=0)
[추가 버튼] isbn13  ──> POST /api/mybooks
                          ├─ Books에 ISBN13 있음 → 그대로 사용
                          └─ 없음 → 카카오 ISBN 조회 + 국립중앙도서관 서지정보 (동시)
                                    ├─ 둘 다 없음 → 400 "해당 책 정보를 찾을 수 없습니다."
                                    ├─ 카카오 장애 → 502/504
                                    └─ 그 외 → Books 저장 (서지정보 실패·키 없음이면 totalPages=0, 장르 없음)
                        → UserBooks 저장 → MyBookDto
```

### 6.5 타임아웃 · 재시도

외부 API 호출(카카오, 국립중앙도서관 모두)은 공통 모듈 `src/Common/Http/ExternalHttp.ts`(`fetchJsonWithRetry`)를 거친다.

| 항목 | 값 |
| --- | --- |
| 요청 1회 제한 시간 | 3초 |
| 최대 시도 횟수 | 3회 (첫 시도 포함) |
| 재시도 대기 | 300ms 기준 지수 증가 + 무작위 (최대 2초). `Retry-After` 헤더가 있으면 그 값 (최대 2초) |
| 최악의 응답 시간 | 약 10초 (3초 × 3회 + 대기) |

| 외부 API 결과 | 재시도 | 최종 응답 |
| --- | --- | --- |
| 네트워크 오류, 연결 거부 | O | 502 |
| 시간 초과 | O | 504 |
| 429, 500, 502, 503, 504 | O | 502 |
| 그 외 4xx (카카오 키 오류 401 등) | X | 502 |
| 응답이 JSON이 아님 | X | 502 |
| 국립중앙도서관 `RESULT: "ERROR"` 응답 (HTTP 200) | X | 단건 조회에서는 페이지 수·장르 없이 진행 (서버 로그에 경고), 보정 스크립트에서는 해당 책 건너뜀 |

재시도 시 서버 콘솔에 `[카카오 도서 검색] HTTP 503 → 312ms 후 재시도 (2/3)` 형식으로 기록된다 (국립중앙도서관은 `[국립중앙도서관 서지정보]`).

## 7. 취향 · 추천 API

모두 인증 필요.

| Method | Path | 요청 | 응답 |
| --- | --- | --- | --- |
| GET | `/api/taste/genres` | - | `200 GenreOptionDto[]` (`BOOK_GENRES` 순서) |
| GET | `/api/taste/me` | - | `200 TasteProfileDto` |
| PUT | `/api/taste/me/genres` | `{ genres: string[] }` | `200 TasteProfileDto` |
| GET | `/api/taste/recommendations?take=10` | - | `200 RecommendationDto[]` |

```ts
interface GenreOptionDto { genre: string; bookCount: number; }
interface TasteProfileDto {
  preferredGenres: string[];                       // 마이페이지에서 고른 선호 장르 (고른 순서)
  topGenres: { genre: string; share: number }[];   // 취향 상위 5개 장르, share = 전체 대비 비율 (0~1)
  group: { genre: string; memberCount: number } | null;  // 취향 그룹. 취향 정보가 없으면 null
  similarReaderCount: number;                      // 취향이 비슷한 독자 수 (최대 20)
}
interface RecommendationDto {
  bookId: number; title: string; author: string; publisher: string | null; cover: string | null;
  isbn13: string;        // 책장 추가: POST /api/mybooks { isbn13 }
  totalPages: number; genre: string | null;
  score: number;         // 0~1, 높은 순으로 정렬됨
  reasons: string[];     // 예: "관심 장르 '소설/시/희곡'", "취향이 비슷한 독자 2명이 읽은 책", "3명이 읽고 있는 책"
}
```

### 7.1 장르

- 장르는 국립중앙도서관 서지정보의 **한국십진분류(KDC)** 로 정한다 (`src/books/Genre.ts`).

| KDC | 장르 |
| --- | --- |
| 8x1 / 8x2 / 8x3 / 8x4 (810 이상) | 시 / 희곡 / 소설 / 에세이 |
| 그 밖의 8xx | 문학 |
| 320~329 | 경제·경영 |
| 0xx / 1xx / 2xx / 3xx / 4xx / 5xx / 6xx / 7xx / 9xx | 총류 / 철학·심리 / 종교 / 사회과학 / 자연과학 / 기술·공학 / 예술 / 언어 / 역사·지리 |

- 책장 추가 시 `Books.Category`(`"KDC 813.7"`), `Books.Genre`에 저장한다. 서지정보에 KDC가 없거나 조회에 실패한 책은 장르가 없다.
- 장르가 비었거나 페이지 수가 0인 책은 보정 스크립트로 채운다. 국립중앙도서관 키가 필요하고, 이미 있는 값은 덮어쓰지 않아 여러 번 실행해도 된다.
  - 운영 컨테이너: `node dist/scripts/backfillBookDetails.js`
  - 로컬: `npm run build && npm run backfill:books`
- 선택지(`/genres`)는 `BOOK_GENRES`의 15개 장르 전체를 반환한다. 등록 도서가 없는 장르도 선택할 수 있으며 `bookCount`는 0이다.

### 7.2 선호 장르 저장

- 보낸 목록으로 **전체 교체**한다. 빈 배열이면 모두 해제.
- 앞뒤 공백 제거, 중복 제거 후 최대 **5개**, 각 **30자** 이하. 위반 시 `400 { message }`.
- 선택지에 없는 장르도 저장은 되지만, 그 장르의 책이 등록되기 전까지는 추천에 영향이 없다.

### 7.3 계산 방식

취향 벡터 (사용자별 장르 가중치 합)

| 신호 | 가중치 |
| --- | --- |
| 선호 장르 | 3 |
| 책장에 담은 책 | 1 + 읽은 비율(0~1) |
| 한줄평 1개 | 0.5 |
| 다른 사람 한줄평에 남긴 반응 1개 | 0.25 |

- **취향 요약·그룹**: 선호 장르를 저장한 사용자는 저장한 장르 안에서 가중치 비율과 대표 장르를 계산한다. 선호 장르가 없으면 전체 독서 활동을 사용한다. 대표 장르가 같은 사용자끼리 한 그룹이며, `memberCount`는 나를 포함한다.
- **비슷한 독자**: 취향 벡터의 코사인 유사도가 0보다 큰 상위 20명.
- **추천 점수** = 장르 일치 × 0.5 + 비슷한 독자가 읽은 책 × 0.35 + 인기 × 0.15 (각 0~1)
  - 장르 일치: 그 책 장르의 내 가중치 ÷ 내 최대 가중치
  - 비슷한 독자: 그 책을 읽은 비슷한 독자의 유사도 합 ÷ 비슷한 독자 전체의 유사도 합
  - 인기: log(1 + 읽은 사람 수) ÷ log(1 + 가장 많이 읽힌 책의 읽은 사람 수)
  - "읽은 책" = 책장에 있거나 한줄평을 쓴 책. 내가 이미 읽은 책과 ISBN13이 없는 책은 제외
- 취향 정보가 전혀 없는 신규 사용자는 인기 점수만으로 추천한다.
- 후보는 우리 DB에 등록된 책(누군가 책장에 담은 책)뿐이다. 외부 API의 신간·베스트셀러는 포함하지 않는다.
- 요청마다 전체 사용자 신호를 읽어 메모리에서 계산한다. 사용자가 수천 명 규모를 넘으면 캐시나 사전 계산이 필요하다 (1.3.1.3 성능 검증 때 확인).

## 8. 규격 이슈 및 후속 작업

| # | 내용 | 관련 WBS |
| --- | --- | --- |
| 1 | ~~WBS는 카카오 기준인데 구현은 알라딘~~ → 검색은 카카오, 페이지 수·장르는 국립중앙도서관으로 전환 (6장, 알라딘 종료). 서지정보에 쪽수가 없는 책은 `totalPages=0`이라 진행률 상한 검증이 빠짐 | 1.2.2.1, 1.2.2.2 |
| 2 | ~~외부 API 호출에 타임아웃·재시도가 없음, 실패 시 400~~ → 타임아웃·재시도 및 502/504 분리 반영 (6.5) | 1.2.2.2 |
| 3 | "찾을 수 없음"(`위시리스트에 없는 책입니다`)과 "중복"(`이미 등록된 책`)이 모두 `400` → `404`/`409` 분리 제안. 프론트는 `message`만 쓰므로 영향 적음 | 1.2.1.3 |
| 4 | 이메일 인증(`send-code`, `verify`)과 Google 리디렉트·코드 교환을 프론트에 연결함. 실제 메일 발송·Google 계정 로그인·DB 저장은 환경 설정 후 검증 필요. [2026-11-03 연동 점검](integration-check-2026-11-03.md) 참고 | 1.2.1.1, 1.1.2.5 |
| 5 | 독서 상태(읽는 중/완독 등) 필드와 API가 없음 | 1.2.1.3, 1.2.1.4 |
| 6 | 반응 카운트는 응답으로 바로 갱신되지만, 다른 사용자가 누른 반응은 목록을 다시 불러와야 보인다. 화면에 푸시가 필요하면 SSE 추가 검토 | 1.2.4.1, 1.2.4.2 |
| 7 | 한줄평 조회 API는 요청한 `currentPage`를 그대로 믿음 (내 책장·진행도와 대조하지 않음). 반응 API도 같은 기준으로, 볼 수 있는 한줄평인지 따로 검사하지 않음 | 1.2.4.1 |
| 8 | 사용자·한줄평 삭제 기능이 생기면 반응 기록은 함께 지워지지만(CASCADE) 카운트는 줄지 않으므로, 그때 카운트 재계산을 같이 넣어야 함 | 1.2.4.1 |
