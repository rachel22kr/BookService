# 프론트엔드·백엔드 연동 점검

수행일: 2026-11-03 (Asia/Seoul). 11월 4일 완료 목표에 대한 사전 점검이며, 실제 서비스 연동 완료 판정은 보류한다.

## 1. 구조 및 Git 상태

- 지정된 `C:/project/BookService/main`은 존재하지 않는다. 사용자 확인을 받아 `C:/project/BookService/BookService-main`에서 작업했다.
- 통합 폴더는 main `7193a9b`, 추적 origin/main과 커밋 차이 0/0. PR #3 frontend 병합 포함, PR #6 `6d2ba53` 미포함. 이번 작업에서 fetch/merge/commit/push는 하지 않았다.
- 별도 `BookService-frontend`는 frontend `bcceb54`. 기존 두 폴더의 미커밋 변경은 `.env.example` 삭제였으며 그대로 보존했다. 이번 수정은 통합 폴더에만 적용했다.
- 프론트: React 19 / Vite 7, `frontend/src`, 빌드 결과 `wwwroot`. 백엔드: TypeScript / Express 4, `src/Program.ts`, 도메인별 Controllers/Services/Dtos. NestJS가 아니다.
- DB: `pg` 기반 PostgreSQL. 스키마는 Migrations 소스에서 확인했으며 실제 DB 스키마 조회는 인증 실패로 불가능했다. ORM 교체·스키마 변경은 하지 않았다.
- 런타임: Node 24.21.0 / npm 11.19.0. 루트 Node >=20.12, 프론트 >=22.12 조건 충족.
- 기본 접속: 백엔드 `http://localhost:8080`, 개발 프론트 `http://localhost:5173`. 프론트는 상대 `/api`를 호출하며 Vite가 백엔드로 프록시한다. `API_PROXY_TARGET`은 서버 설정이며 브라우저에 API 키를 전달하지 않는다.

환경 설정은 실제 값을 출력하지 않고 존재/비어 있음/예제 형태만 확인했다.

| 설정 | 확인 결과 |
| --- | --- |
| 루트 `.env` | 존재 |
| `frontend/.env`, `.env.local` | 없음. 기본 개발 프록시 사용 |
| ConnectionStrings__DefaultConnection | 설정 존재, 실제 접속 `28P01` 비밀번호 인증 실패 |
| Jwt__Key | 설정 존재, 예제 값 형태. 실제 보안 키로 교체 필요 |
| Aladin__TtbKey | 설정 존재, 예제 값 형태. 실제 공급자 요청에서도 오류 응답 확인 |
| Google__ClientId / ClientSecret / RedirectUri | 설정 존재. 실제 계정 로그인 및 Google Console 등록 상태는 미검증 |
| Google RedirectUri | 현재 localhost 요청과 호스트·백엔드 포트·콜백 경로가 일치함을 값 비노출 비교로 확인 |
| OAuth__AllowedRedirectOrigins | 없음. 현재 로컬 개발 주소는 기존 허용 규칙으로 허용됨 |
| Resend__ApiKey / Resend__From | 없음. 현재 구현은 키가 없으면 실제 메일을 보내지 않는 개발 모드 |

## 2. 전체 API 연결 상태

아래의 '코드상 연결되어 있지만 실행 검증 필요'는 실제 DB·메일·Google·공급자와의 성공 검증이 필요하다는 뜻이다. 자동화 계약 검사는 실제 HTTP/Express/프론트 어댑터를 사용하지만 DB/메일/외부 공급자는 대역이다. 이를 실제 서비스 정상 연결로 간주하지 않는다.

공통 프론트 어댑터: `frontend/src/api.js`. Auth 화면은 `pages/Auth.jsx`, OAuth 리디렉트는 `oauth.js`를 사용한다. 아래 백엔드 경로는 모두 `src/` 기준이다.

| Method / API 경로 | 프론트 호출 위치 | 백엔드 구현 위치 | 연결 상태 및 실행 근거 |
| --- | --- | --- | --- |
| POST /api/auth/login | api.login / Auth.submit | auth/Controllers/AuthController.ts → AuthService.login | **오류 발생**: 현재 실제 요청 400, DB 28P01. 계약 검사와 실제 AuthService의 정규화·비밀번호·JWT 검사는 대역 DB로 통과 |
| POST /api/auth/register | api.register / Auth.submit | AuthController.ts → AuthService.register | **코드상 연결되어 있지만 실행 검증 필요**: 이메일 인증 선행 흐름 수정. 실제 가입 미검증 |
| POST /api/auth/email/send-code | api.sendCode / Auth.verifyEmail | auth/Controllers/EmailVerificationController.ts → EmailVerificationService | **코드상 연결되어 있지만 실행 검증 필요**: 연결 누락 수정. 메일 키 없음/DB 인증 실패 |
| POST /api/auth/email/verify | api.verifyEmail / Auth.verifyEmail | EmailVerificationController.ts → EmailVerificationService | **코드상 연결되어 있지만 실행 검증 필요**: 대역 HTTP·DOM 흐름 통과, 실제 코드 확인 미검증 |
| GET /api/auth/oauth/google/start | oauth.startGoogleLogin / Auth 버튼 | auth/Controllers/OAuthController.ts → GoogleOAuthService | **정상 연결(시작 단계만)**: 실제 Vite 프록시 경유 302, Google 대상·콜백 경로·state 쿠키 확인 |
| GET /api/auth/oauth/google/callback | Google → 백엔드 → Auth 화면 | OAuthController.ts / OAuthStateStore | **코드상 연결되어 있지만 실행 검증 필요**: 성공 프로필 조회·계정 연결 미검증. 대역 취소/state/cookie 흐름 통과 |
| POST /api/auth/oauth/exchange | api.exchangeOAuth / oauth.completeGoogleLogin | OAuthController.ts / OAuthStateStore / AuthService.loginById | **코드상 연결되어 있지만 실행 검증 필요**: 대역 코드 1회 소모·401 및 프론트 StrictMode 중복 방지 통과 |
| GET /api/library/search?keyword= | api.search / pages/Search.jsx | books/Controllers/LibraryController.ts → BookService.searchAladin | **오류 발생**: 현재 알라딘 HTTP 200 오류를 200 []로 잘못 숨김. 정상 검색 성공 미검증 |
| GET /api/mybooks | api.shelf / pages/Shelf.jsx | books/Controllers/MyBookController.ts → MyBookService.getMyBooks | **코드상 연결되어 있지만 실행 검증 필요**: 실제 미인증 401, 인증 사용자 DB 조회 미검증 |
| POST /api/mybooks {isbn13} | api.add / pages/Search.jsx | MyBookController.ts → MyBookService.addBook | **코드상 연결되어 있지만 실행 검증 필요**: 실제 DB 저장 미검증. DTO/중복 메시지/요청 ISBN 보호 검사 통과 |
| DELETE /api/mybooks/{bookId} | api.remove / pages/Shelf.jsx | MyBookController.ts → MyBookService.removeBook | **코드상 연결되어 있지만 실행 검증 필요**: HTTP 대역 204·프론트 확인/오류 UI 통과 |
| PATCH /api/mybooks/{bookId}/page {currentPage} | api.updatePage / pages/Reader.jsx | MyBookController.ts → MyBookService.updatePage | **코드상 연결되어 있지만 실행 검증 필요**: 대역 저장 응답 반영·재조회 통과, 실제 영속성 미검증 |
| GET /api/review/near?bookId=&currentPage=&take=5 | api.nearby / pages/Reader.jsx | reviews/Controllers/ReviewController.ts → ReviewService.getNearbyReviews | **코드상 연결되어 있지만 실행 검증 필요**: 경로/파라미터/응답 계약 통과, 실제 DB 미검증 |
| POST /api/review {bookId,page,content} | api.review / pages/Reader.jsx | ReviewController.ts → ReviewService.createReview | **코드상 연결되어 있지만 실행 검증 필요**: 계약·UI 흐름 통과, 실제 DB 작성 미검증 |
| GET /api/review/mine | api.mine / pages/MyReviews.jsx | ReviewController.ts → ReviewService.getMyReviews | **코드상 연결되어 있지만 실행 검증 필요**: 실제 미인증 401, 로그인 사용자의 목록 미검증 |
| 독서 상태 조회/변경 | 현재 호출 없음 | UserBook/MyBookDto/Controller에 필드·API 없음 | **미구현**: WANT_TO_READ/READING/FINISHED 등 계약부터 필요 |
| 카카오 기본 검색 | 현재 호출 없음 | 카카오 클라이언트/설정/매핑 없음 | **미구현**: 현재 알라딘 검색만 존재 |

추가 제공 API: GET `/api/library`(DB 목록), `/api/library/lookup?isbn=`(알라딘 단건), `/api/review/closest`, `/api/review/timeline`. 현재 React는 이들을 직접 호출하지 않는다. Reader 상세 정보는 책장 응답의 MyBookDto를 사용한다. 단건 조회는 서버의 책장 추가 과정에서도 호출된다. 실제 `/library`는 DB 오류로 400, `/lookup`은 잘못된 공급자 설정에서 404를 반환했다.

API 경로·메서드·현재 DTO 간 불일치는 발견하지 않았다. Swagger의 Auth/Library/Review 대소문자 표기는 Express 기본 대소문자 비구분 라우팅과 호환된다. 다만 Google 콜백 및 다수 오류 응답이 Swagger에 빠져 있고, 팀의 '카카오 검색' 방향과 현재 알라딘 구현은 일치하지 않는다.

## 3. 로그인·인증 점검

- 이메일 인증 없이 register만 요청하던 화면을 기존 send-code → verify → register 흐름에 연결했다. 현재 이메일의 인증 성공 전 가입을 막으며, 이메일 변경 시 이전 주소의 인증 상태를 재사용하지 않는다. 코드 오류·만료·429 메시지를 표시하고 재발송할 수 있다. 최종 가입 가능 여부는 계속 백엔드가 판단한다.
- 이메일 로그인은 회원가입과 같이 trim/lowercase한다. 백엔드도 LOWER(Email) 조건과 정규화된 값으로 조회한다. 비밀번호 문자열은 변경하지 않는다.
- Google 로그인은 브라우저의 sessionStorage에 랜덤 state/시작 시점을 저장한다. 콜백의 state·10분 유효기간을 검사하고 URL의 code/state/error를 제거한 뒤 기존 exchange API로 교환한다. 불일치·취소·교환 실패는 로그인 완료로 처리하지 않는다. React StrictMode에서도 교환 1회만 수행한다.
- 개발 서버 기본 호스트를 127.0.0.1에서 localhost로 바꿨다. 현재 Google 콜백 호스트와 달라 state 쿠키가 누락될 수 있던 문제를 피한다. 이 환경에서는 `http://localhost:5173`을 사용한다. 별도 배포 시에는 실제 공개 주소 기준 Google callback과 쿠키 호스트/허용 origin 설정을 함께 검증해야 한다.
- 백엔드 OAuth 쿠키의 잘못된 percent encoding이 URIError를 발생시키던 부분을 처리해 400으로 거절한다.
- 기존 localStorage의 token/user 저장, 새로고침 복원, Bearer 전달, 로그아웃 제거를 유지했다. 401 응답 시 현재 세션만 만료 처리한다. 이전 세션의 늦은 응답이 새 세션을 변경하지 않는 기존 테스트도 통과했다.
- JWT 만료 허용 오차 300초는 기존 설정 그대로다. 만료 검사는 이를 초과한 토큰으로 확인했다. 새로운 인증 구조나 refresh token은 도입하지 않았다.
- 실제 Google 로그인·메일 수신·회원가입·정상 로그인 성공은 미검증이다. 설정 존재나 Google 시작 302를 성공 로그인으로 간주하지 않는다. Google Console에 등록된 URI와의 실제 대조도 미검증이다.

## 4. 도서 검색 점검

- 실제 흐름은 알라딘 ItemSearch → 검색 카드, ISBN13 → 책장 POST → 필요 시 ItemLookUp/OptResult=itemPage → Books/UserBooks 저장이다. 카카오 검색과 알라딘 결과를 합치는 코드는 없다.
- 검색 DTO: title/author/publisher/totalPages/isbn13/cover. 검색의 totalPages는 항상 0, 단건의 subInfo.itemPage는 없으면 0이다. 페이지 수를 검색 결과에서 임의 추정하지 않는다.
- 카드·표지 대체·빈 결과·로딩·오류·재시도·중복 추가 방지는 기존 구현 및 테스트를 유지한다. 502/504 {message}는 기존 프론트 어댑터가 표시하며 로그아웃시키지 않는다.
- 실제 공급자에 기존 설정으로 읽기 요청한 결과 HTTP 200 안에 errorCode가 있고 item 배열이 없었다. 현재 main은 이를 빈 검색 결과 또는 404로 숨긴다. 이를 정상 무결과로 판정할 수 없다.
- PR #6이 미반영되어 타임아웃/재시도/502·504 분리가 현재 main에 없다. 기존 PR과 충돌할 수 있는 동일 모듈 개발·부분 복제·브랜치 병합은 보류했다. PR #6의 HTTP 200 공급자 오류 처리 문제는 앞선 pr6-review-report.md에도 기록되어 있다.
- 추가 시 조회된 ISBN이 요청 ISBN과 다르거나 없으면 DB INSERT 전에 중단하는 최소 검사를 MyBookService에 추가했다. 서로 다른 도서를 잘못 저장하는 것을 막는다. 향후 카카오/알라딘 병합도 동일 ISBN·판본 기준이어야 하며 제목만으로 결합하면 안 된다.
- 기존 Books에 페이지 수 0으로 저장된 경우 addBook은 기존 행을 재사용하므로 자동 보강하지 않는다. 누락 값 보강 정책과 실제 공급자 키 준비가 필요하다.

## 5. 내 책장 점검

- 검색 → 추가 → 책장 목록 → Reader 상세 → 페이지 PATCH → 응답 반영 → 목록/감상 새로고침은 이미 연결되어 있다. 신규 상세 엔드포인트를 만들어야만 가능한 구조가 아니다.
- getMyBooks는 UserId로 조회한다. update/remove는 UserId와 BookId로 소유 항목을 먼저 찾는다. DB 소스에는 ISBN13 및 (UserId,BookId)의 unique index가 있다. 사용자별 실제 데이터 분리는 DB 인증 실패로 미검증이다.
- 최대 3권·중복 등록·0 이상 정수 currentPage·알려진 totalPages 상한이 구현되어 있다. 동시 추가의 3권 제한 경쟁까지 해결한 것은 아니며 이번에 트랜잭션 구조를 변경하지 않았다.
- totalPages > 0이면 현재/전체 페이지와 진행률을 표시한다. 총 페이지가 없으면 계산 불가 안내를 유지한다. currentPage를 임의로 독서 상태로 변환하지 않는다.
- 읽고 싶음/읽는 중/다 읽음 필드와 변경 API는 없다. 현재 UI는 이를 명시하고 전체 책장만 표시한다. 필드/마이그레이션/API/UI 필터를 임의로 새로 개발하지 않았다.
- 실제 DB 영속성, 브라우저 새로고침 후 저장 유지, 다른 사용자의 수정 거절, 실제 동시 등록은 미검증이다. DOM·대역 서비스의 read-after-write 테스트를 실제 저장 검증으로 간주하지 않는다.

## 6. 실제 수정 파일

| 파일 | 변경 목적 |
| --- | --- |
| frontend/src/api.js | 기존 이메일 인증 및 OAuth exchange 호출 3개 추가 |
| frontend/src/pages/Auth.jsx | 인증 선행·오류·재시도 및 Google 버튼/콜백 연결. 기존 CSS 클래스 재사용 |
| frontend/src/oauth.js | state/만료 검사, 일회용 코드 교환, 콜백 URL 정리 |
| frontend/vite.config.js | 현재 Google callback과 개발 호스트 일치 |
| src/auth/Services/AuthService.ts | 로그인 이메일 정규화 및 대소문자 비구분 조회 |
| src/auth/Controllers/OAuthController.ts | 손상된 쿠키를 400으로 처리 |
| src/books/Services/MyBookService.ts | 공급자 ISBN 불일치 시 저장 차단 |
| frontend/src/App.test.jsx | 실제 필수 이메일 인증 순서에 맞춰 가입 회귀 검사 갱신 |
| frontend/src/Auth.test.jsx | 인증 실패/재시도, OAuth state/StrictMode/만료, 429/502/504 메시지 검사 |
| tests/api-integration.test.cjs | 실제 HTTP/라우터/JWT/프론트 어댑터 계약 및 최소 서비스 수정 검사 |
| docs/api-spec.md | 해결된 프론트 인증 연결 누락 항목 갱신 |
| docs/integration-check-2026-11-03.md | 본 보고서 |
| wwwroot/index.html / react-assets/index-BFN73GmV.js | 배포용 프론트 빌드 갱신. 기존 생성 자산 삭제하지 않음 |

기존 `.env.example` 삭제는 이번 변경이 아니다. 실제 환경 파일·비밀키·lockfile·스키마·기존 스타일시트는 수정하지 않았다. BookService-frontend 폴더에도 수정 사항을 복사하거나 병합하지 않았다.

## 7. 수행 검증

| 명령/검사 | 결과 및 한계 |
| --- | --- |
| npm ci --ignore-scripts --no-audit --no-fund (루트/frontend) | 성공, 새 라이브러리 도입·lockfile 변경 없음 |
| npm run typecheck | 통과 |
| npm run build | 통과 |
| npm --prefix frontend run build | 통과. 실제 서버 HTML/최종 JS 200 |
| npm --prefix frontend test | 7개 파일 68개 통과. 기존 세션/책장/검색/진척률/감상 회귀 포함 |
| node --test tests/api-integration.test.cjs | Node 요약 14개 통과(부모 1개 + 하위 검사 13개). DB/메일/Google/도서 공급자는 대역이며 실제 DB 테스트가 아님 |
| 실제 PostgreSQL 연결/읽기 시도 | 실패 28P01. 스키마 조회·쓰기·마이그레이션 미실행 |
| 실제 백엔드 기동 | 기존 SKIP_DB_MIGRATIONS=true로 스키마 변경 없이 기동. 기본 마이그레이션을 포함한 정상 기동 성공으로 간주하지 않음 |
| 실제 GET /, /swagger/v1/swagger.json, 최종 JS | 200 |
| 실제 Vite / 및 /api 프록시 | / 200, 미인증 /api/mybooks 401, 검색 200(오류를 숨긴 빈 결과이므로 정상 검색 아님) |
| 실제 DB 목록·이메일 로그인 요청 | 각각 400. 정상 사용자 응답 검증 실패 |
| 실제 Google 시작 | 직접 백엔드 및 Vite 경유 302, Google 대상/state cookie/callback 호스트·경로 확인 |
| 실제 익명 /mybooks, /review/mine | 401 |
| CORS/OPTIONS | 실제 서버와 계약 테스트 모두 204, Authorization/Content-Type/PATCH 허용. 기존 cors() 유지 |
| ISBN 불일치 | 실제 MyBookService + 대역 DB로 다른/빈 ISBN 거절 및 DB 쓰기 없음 확인 |
| git diff --check | 통과 |
| 민감정보 | 변경/신규 파일에 설정된 인증정보 값이 포함되는지 값 비노출 검사: 0건. staged 변경 없음, 커밋 없음 |
| 실제 브라우저 UI | 도구가 Windows 현재 브라우저 URL을 안전하게 식별하지 못해 중단. DOM 테스트 및 HTTP만 수행, 시각/모바일 배치는 미검증 |

검토용 서버는 작업 종료 시 중단했다. 재실행은 DB/키 설정 확인 후 기존 dev/start 명령을 사용한다. 진단 도중 사용한 임시 서버는 외부 응답·서버 오류 로그에서 인증정보를 출력하지 않도록 별도 실행 래퍼를 사용했다.

## 8. 남은 문제

1. DB 인증 실패로 실제 로그인/책장/진척률/감상 기록의 정상 연동을 검증할 수 없다.
2. 예제 형태의 JWT·알라딘 키, 메일 키 누락. Google Console 설정/실제 로그인 미검증.
3. 카카오 기본 검색 미구현. 알라딘 HTTP 200 오류를 무결과로 숨김. PR #6 미반영 및 검토 지적 미해결.
4. 독서 상태 필드/변경 API 미구현. 총 페이지 누락 값 보강 정책 없음.
5. 실제 사용자/권한 분리·저장 후 재접속·동시 등록·브라우저 수동 통합 검증 미완료.
6. 프론트 작업 폴더에는 이번 통합 폴더 수정이 없다. 후속 작업 전 담당자가 diff를 검토해 작업 기준을 맞춰야 한다.

## 9. 백엔드 담당자 요청

- 올바른 로컬 DB 연결 설정과 검증용 계정을 제공하고 현재 DB의 마이그레이션 적용 여부를 확인한다. 비밀번호를 채팅/보고서/커밋에 남기지 않는다.
- 실제 JWT 서명 키·알라딘 키·메일 설정을 환경에 준비하고 Google Console의 정확한 callback URI를 확인한다. 값을 코드에 하드코딩하지 않는다.
- PR #6의 공급자 HTTP 200 오류를 502로 분리하고, 정상 무결과 404/[]와 구별하는 테스트를 추가한다. 이후 별도 리뷰/승인 과정에서 병합한다.
- 카카오 검색 + 알라딘 페이지 수 조회의 책임·일정·DTO를 확정한다. ISBN13/판본 일치, 누락 ISBN·페이지 수·한쪽 공급자 실패 규칙을 합의한다.
- 독서 상태의 값·기본값·기존 데이터 이관·페이지 변경과 상태 전환 관계·소유권 검사 및 변경 API를 합의한다. 예: `readingStatus` 및 PATCH `/api/mybooks/{bookId}/status`는 제안이며 현재 구현된 API가 아니다.

## 10. 우선순위와 A/B 판정

**A. 실제 정상 연동 여부: 전체 정상으로 판정할 수 없다.** 현재 DB 인증 실패와 공급자 설정 오류가 재현된다. 프론트/Express의 경로·메서드·DTO·인증 헤더 계약 및 수정된 UI 흐름은 자동화 검사에서 통과했으나 실제 로그인·DB·메일·Google 로그인 성공은 확인하지 못했다. 11월 4일 완료 목표는 이 차단 요인 해소 후 재검증이 필요하다.

**B. 11월 6일 '내 책장 화면 및 진척률 연결'을 위해 필요한 일:**

1. 최우선: DB 인증 및 실제 인증/도서 키 설정을 바로잡고, 마이그레이션 상태와 실제 로그인 계정을 준비한다.
2. 핵심 책장/진척률 경로와 UI는 이미 있다. 실제 계정으로 검색 → ISBN 일치 도서 추가 → 책장 목록 → Reader → currentPage 저장 → 목록 재조회/브라우저 새로고침 후 유지까지 검증한다. 다른 계정 분리, 미소유 수정, 중복/3권 제한, 페이지 경계값/오류도 함께 검증한다.
3. totalPages가 실제로 채워지는지 확인하고 0인 기존 도서의 보강 정책을 결정한다. 값이 없으면 현재 '계산 불가' 표시가 맞으며 임의 진행률을 만들지 않는다.
4. '읽고 싶음/읽는 중/다 읽음'까지 목표에 포함한다면, 아직 없는 UserBook 상태 필드·DB 이관·DTO·상태 변경 API를 백엔드가 제공한 뒤 프론트 상태 설정/필터/재조회/상태별 빈 UI를 연결해야 한다. 현재 페이지 값만으로 상태를 추정해서 완료 처리하지 않는다.
5. 수정 diff를 검토해 프론트 작업 기준을 맞추고, PR #6/공급자 오류 처리와 실제 브라우저 수동 회귀를 완료한다. 이번 작업은 커밋·브랜치 병합·push를 하지 않았다.
