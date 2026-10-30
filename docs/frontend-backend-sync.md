# 프론트엔드-백엔드 맞추기 작업 계획

- 작성일: 2026-10-30
- 대상: 하성연(백엔드), 이영재(프론트엔드)
- 관련 문서: [api-spec.md](api-spec.md) (FE-BE 연동 규격)

## 1. 현재 상태

| 브랜치 | 상태 |
| --- | --- |
| `main` | 백엔드 최신. 이메일 인증, Google 로그인, 환경변수 설정(5da44e7) 반영 |
| `feature/web-oauth-cleanup` | WinForms 제거, Google 로그인 웹 리디렉트 지원, 연동 규격 문서. `main` 대상 PR |
| `frontend` | React 프론트엔드. 5da44e7 **이전** main에서 갈라짐 |

문제점
- `frontend`에 회원가입(이메일 인증)·Google 로그인 화면이 없음 → main 백엔드에 붙이면 **회원가입 실패** ("이메일 인증이 필요합니다")
- `frontend`와 `main`을 합치면 4개 파일 충돌: `Dockerfile`, `.dockerignore`, `.gitignore`, `README.md`

## 2. 브랜치 전략

`frontend`에 직접 커밋하지 않고, 새 브랜치에서 합친 뒤 PR로 넣는다.

```
frontend ──┬──────────────────────────── (PR 병합) ──> frontend (main과 맞춰진 상태)
           └─ merge/main-into-frontend ─┘
                 ↑ 여기서 main을 병합하고 충돌 정리
```

- `frontend`는 이영재 님 작업 브랜치라 직접 푸시하지 않는다.
- 충돌 정리 내용은 PR에서 이영재 님이 확인 후 병합한다.

## 3. 진행 순서

```
① 하성연: 백엔드 PR 병합 → merge/main-into-frontend에서 main 합치기 → frontend로 PR
② 이영재: 맞춰진 frontend에서 회원가입·Google 로그인 화면 연동
③ 같이: 로컬에서 전체 흐름 테스트 → frontend를 main에 병합
```

## 4. 하성연 할 일 (백엔드)

- [x] **백엔드 PR 병합**: `feature/web-oauth-cleanup` → `main` (#2)
- [x] **`merge/main-into-frontend` 브랜치 생성** (`frontend`에서 분기) 후 `main` 병합, 충돌 정리
  - `Dockerfile`: 프론트 빌드 단계(`npm run build:web`, `COPY --from=build /src/wwwroot`) 유지, `COPY appsettings.json` 줄 삭제 (없으면 빌드 실패)
  - `.dockerignore`: `.env` 제외 규칙 유지, `Sync.WinForms/` 줄 삭제
  - `.gitignore`, `README.md`: 양쪽 내용 합치기
  - `src/Program.ts`: frontend 쪽 `SKIP_DB_MIGRATIONS` 변경 유지
- [x] **동작 확인**: 백엔드 타입 검사·빌드, 프론트 빌드, 프론트 테스트(`npm --prefix frontend test`, 44개 통과)
  - DB 연결이 필요한 실제 서버 실행은 미확인
- [x] **`merge/main-into-frontend` → `frontend` PR** 올리기
- [ ] **로컬 Google 로그인 설정 공유**
  - Google 클라이언트 ID/Secret 공유, 테스트 모드면 팀원 계정을 테스트 사용자로 추가
  - 로컬 `.env`: `Google__RedirectUri=http://localhost:5173/api/auth/oauth/google/callback`
  - 같은 주소를 Google 콘솔 "승인된 리디렉션 URI"에 등록
- [x] **api-spec.md에 웹 연동 가이드 추가** (Google 로그인 흐름, 콜백 파라미터, `error` 값) — #5

> **왜 로컬에서 RedirectUri를 5173으로 두나?**
> 프론트 개발 서버(Vite `:5173`)가 `/api`를 백엔드(`:8080`)로 넘겨준다. 로그인 시작은 5173에서 하는데 콜백이 8080으로 오면, 브라우저가 로그인 확인용 쿠키(`sync_oauth_state`)를 보내지 않아 로그인이 실패한다. 시작과 콜백을 같은 주소(5173)로 맞춰야 한다.

## 5. 이영재 할 일 (프론트엔드)

- [ ] **맞춰진 `frontend` 브랜치 받기** (①의 PR 병합 후)
- [ ] **`api.js`에 호출 추가**

  | 함수 | 요청 | 응답 |
  | --- | --- | --- |
  | `sendCode({ email })` | `POST /api/auth/email/send-code` | `{ message, expiresInSeconds }` |
  | `verifyEmail({ email, code })` | `POST /api/auth/email/verify` | `{ message }` |
  | `oauthExchange({ code })` | `POST /api/auth/oauth/exchange` | `{ user, accessToken }` (로그인과 같음) |

- [ ] **회원가입 화면에 이메일 인증 추가**
  - 순서: 이메일 입력 → [인증코드 받기] → 6자리 코드 입력 → [확인] → 이름·비밀번호 입력 → [가입하기]
  - 재발송은 60초 뒤부터. 그 전에 누르면 `429` + "N초 후에 다시 요청해주세요"
  - 코드는 10분 유효, 5번 틀리면 다시 받아야 함
  - 인증 후 30분 안에 가입해야 함
- [ ] **Google 로그인 버튼**
  - 시작: 임의의 `state`를 만들어 `sessionStorage`에 저장 → `location.href = /api/auth/oauth/google/start?redirect_uri=${location.origin}/&state=...`
    - `fetch`가 아니라 **페이지 이동**이어야 함
  - 돌아왔을 때 (App 시작 시)
    - 주소에 `?code=&state=`가 있으면 저장한 `state`와 같은지 확인
    - 같으면 `oauthExchange` 호출 → 세션 저장 → `history.replaceState`로 주소창 파라미터 제거
  - 실패: `?error=` 값에 따라 안내
    - `unverified_email`: 이메일 인증이 안 된 Google 계정
    - `server_error`: 서버 오류
    - `access_denied`: 사용자가 Google 로그인 취소
- [ ] **`frontend/index.html` 제목 수정**: `<title>`이 `Sync ? ??? ?? ???`로 깨져 있음

## 6. 같이 정할 것

| 항목 | 선택지 | 비고 |
| --- | --- | --- |
| Google 로그인 콜백 경로 | `/` vs `/oauth/callback` | 지금은 라우터 없이 `page` 상태로 화면 전환 → `/`가 바로 가능 |
| 빌드 결과물 `wwwroot/react-assets` 커밋 여부 | 커밋 유지 vs `.gitignore` 처리 | 현재 파일 10개 쌓임. 배포 때 Dockerfile이 빌드하므로 `.gitignore` 제안. 대신 로컬에서 `npm run build:web` 또는 `npm run dev:web` 필요 |
| 도서 검색 API | 알라딘 유지 vs 카카오 전환 | 검색 결과 카드 화면(1.2.2.3)에 영향 |
| `frontend` → `main` 병합 시점 | ③ 테스트 후 | |

## 7. 로컬 실행 방법 (맞춘 뒤)

```bash
# 백엔드 (터미널 1)
cp .env.example .env   # 값 채우기
npm install
npm run dev            # http://localhost:8080

# 프론트 (터미널 2)
npm --prefix frontend install
npm run dev:web        # http://localhost:5173 (/api는 8080으로 프록시)
```

- API 확인: `http://localhost:8080/swagger`
- `Resend__ApiKey`가 없으면 인증코드가 메일 대신 **백엔드 콘솔**에 출력됨
