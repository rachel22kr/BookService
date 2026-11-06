# Google OAuth 점검 결과 (2026-11-03)

판정: 구현은 프론트엔드까지 연결되어 있지만 실제 Google 브라우저 로그인 완료는 미검증이다. 현재 PostgreSQL 인증 실패와 브라우저 제어 연결 실패가 확인되었다. 설정 존재·시작 302·모의 응답 테스트를 실제 로그인 완료로 간주하지 않는다.

## 설정 및 선행 차단 요인

- 작업 위치: `C:/project/BookService/BookService-main`.
- `.env`가 존재하며 DB 연결 문자열, Google ClientId/ClientSecret/RedirectUri, JWT 설정이 모두 비어 있지 않다. 실제 값은 출력하거나 보고서에 기록하지 않았다.
- 실제 DB 연결의 `SELECT 1` 시도는 PostgreSQL `28P01` 인증 실패다. DB가 연결되지 않으면 콜백에서 사용자/소셜 계정 조회·저장과 exchange의 사용자 조회가 정상 완료될 수 없다. 사용자도 현재 연결 설정을 수정할 수 없다고 답했다.
- Google ClientId/ClientSecret은 기대되는 형식이다. 실제 유효성·동일 Google 프로젝트 소속 여부는 검증되지 않았다.
- RedirectUri의 localhost 호스트, 기본 백엔드 포트, `/api/auth/oauth/google/callback` 경로, 불필요한 query/hash 없음은 값 비노출 비교로 확인했다.
- 시작 응답의 Google 요청 redirect_uri와 백엔드 설정 값이 정확히 일치한다. Google Console의 승인된 redirect URI 등록과 실제 일치하는지는 미검증이다.
- JWT 설정은 예제 형태다. 실제 인증 환경에서는 안전한 서명 키로 교체해야 한다. 이번에는 환경 설정이나 키를 변경하지 않았다.

## 현재 구현

1. Auth 화면의 Google 버튼 → `frontend/src/oauth.js`에서 랜덤 state 및 시작 시점을 sessionStorage에 저장.
2. GET `/api/auth/oauth/google/start` → 허용된 복귀 URI 확인, HttpOnly/SameSite=Lax state 쿠키, Google 인증 주소로 이동.
3. Google → GET `/api/auth/oauth/google/callback` → 서버 state와 쿠키 확인, Google 토큰·프로필 조회.
4. `AuthService.findOrCreateSocialUser` → 기존 연결 확인, 인증된 이메일 계정 연결 또는 신규 사용자/연결 생성.
5. 서버가 1분 유효한 일회용 교환 코드로 프론트에 복귀. state는 10분 유효하고 서버 메모리에 보관되므로 로그인 진행 중 서버를 재시작하면 무효화된다.
6. 프론트가 state/만료를 검사하고 URL의 code/state/error를 제거한 다음 POST `/api/auth/oauth/exchange`.
7. `AuthService.loginById`가 JWT와 사용자 정보를 반환하고 App이 localStorage에 token/user를 저장.
8. 앱 초기화 시 readSession으로 복원하고 Bearer 토큰을 API에 전달. 로그아웃/현재 세션 401은 저장 상태를 제거한다.

구현 파일: `src/auth/Controllers/OAuthController.ts`, `src/auth/Services/GoogleOAuthService.ts`, `OAuthStateStore.ts`, `AuthService.ts`, `frontend/src/oauth.js`, `pages/Auth.jsx`, `api.js`, `App.jsx`.

## 이번에 실행한 검증

| 항목 | 결과 | 실제 성공 검증 범위 |
| --- | --- | --- |
| DB 연결 | 실패 28P01 | 실제 DB 접속 실패 확인, DB 쓰기/마이그레이션 미실행 |
| OAuth 시작 | 실제 HTTP 302 | Google 대상, 설정된 redirect_uri와 일치, state 쿠키 HttpOnly/Lax 확인 |
| 취소 콜백 | 실제 HTTP 302 | 같은 쿠키/state에서 access_denied와 클라이언트 state를 유지해 프론트로 복귀 |
| 잘못된 state | 실제 HTTP 400 | 인증 우회 없이 거절 |
| 잘못된 exchange 코드 | 실제 HTTP 401 | JWT 발급 없이 거절 |
| 통합 프론트 HTML/JS | 실제 HTTP 200/200 | 정적 자산 제공만 검증 |
| TypeScript typecheck/build | 통과 | 현재 소스 컴파일 검증 |
| Node HTTP/서비스 계약 검사 | 14개 통과(부모 포함) | Express/JWT/프론트 어댑터는 실제, DB·Google·공급자는 대역 |
| 기본 프론트 전체 테스트 | 실패 | 14개 실패/29개 통과, 워커 시작 오류 4건 및 5초 타임아웃. 일부 파일은 시작하지 못함 |
| 인증·세션·App 제한 재실행 | 3개 파일 28개 통과 | 워커 1개/20초 제한으로 실행. 모의 Google 교환·state·StrictMode, 저장/복원/로그아웃/세션 401 확인 |
| 실제 브라우저 | 접근 실패 | browser access host unavailable, native list_apps timeout. 재시도 및 세션 초기화 후에도 동일 |
| Google 계정 인증 성공 | 미검증 | 브라우저 계정 선택/동의/인증 미실행 |
| 성공 Google 콜백과 실제 사용자 저장 | 미검증 | Google 인증 미실행 및 DB 인증 실패 |
| 실제 로그인 JWT 저장/새로고침 유지 | 미검증 | 모의 응답 테스트 통과를 실제 Google 로그인 검증으로 간주하지 않음 |

제한 재실행 명령:

```powershell
npm --prefix frontend test -- src/Auth.test.jsx src/Session.test.jsx src/App.test.jsx --maxWorkers=1 --testTimeout=20000 --reporter=dot
```

이번 제한 재실행은 실행 옵션만 바꿨다. 프로젝트 테스트 설정이나 시간 제한을 수정하지 않았다. 기본 전체 테스트가 실패한 사실도 유지하며 전체 테스트 통과로 보고하지 않는다.

HTTP 진단은 기존 `SKIP_DB_MIGRATIONS=true`로 별도 프로세스를 기동해 수행했다. 이는 정상 DB 초기화 성공을 의미하지 않는다. 진단 프로세스는 종료했고 기존 실행 중인 Vite/DB는 중단하지 않았다. 재사용 가능한 진단 스크립트는 프로젝트 밖 `C:/project/BookService/oauth-runtime-check.cjs`에 있으며 비밀값·쿠키·코드·토큰을 출력하지 않는다.

## 필요한 조치와 재검증 순서

1. `ConnectionStrings__DefaultConnection`의 대상 DB 서버·계정·비밀번호가 실제 PostgreSQL 설정과 일치하도록 로컬에서 수정한다. 실제 비밀값을 채팅이나 커밋으로 공유하지 않는다. 설정 수정 후 백엔드를 재시작한다.
2. Google Console에서 해당 웹 클라이언트의 승인된 redirect URI가 현재 의도한 로컬 콜백 `http://localhost:8080/api/auth/oauth/google/callback`과 정확히 같은지 확인한다. 프론트 복귀 주소 `http://localhost:5173/`와 Google의 서버 콜백 주소는 서로 다른 역할이다.
3. 이 환경에서는 브라우저를 localhost 주소로 열어 쿠키 호스트를 일치시킨다. 127.0.0.1과 localhost를 로그인 진행 중 혼용하지 않는다. 프론트와 백엔드를 동일 공개 주소로 제공하는 배포 환경에서는 실제 공개 주소 기준으로 다시 검증한다.
4. 예제 JWT 서명 설정을 안전한 실제 값으로 교체하고 서버를 재시작한다. Google 설정이 형식만 맞고 유효하지 않은 경우 동일 클라이언트의 실제 설정으로 수정한다.
5. DB 연결 및 필요한 Users/UserLogins 스키마 확인 후 프론트 Google 버튼으로 새 로그인 절차를 시작한다. 진행 중 서버 재시작은 피한다.
6. 실제 계정 인증 → 성공 콜백 → 사용자/소셜 연결 → 코드 1회 교환 → localStorage 저장 여부(값 비노출) → 인증 API → 브라우저 새로고침 유지 → 로그아웃 순서로 검증한다. 비밀번호·2단계 인증은 사용자가 직접 처리한다.

## 변경 및 보존

이번 점검에서는 운영 소스와 `.env`를 변경하지 않았다. 본 보고서와 프로젝트 밖 진단 스크립트만 추가했다. 이전 미커밋 변경 및 `.env.example` 삭제를 보존했다. 커밋·브랜치 병합·push는 수행하지 않았다.
