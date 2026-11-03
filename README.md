# Sync (신스): 페이지 기반 독서 한줄평 시스템

---

## 1. 최종 설계 목표 (Project Goals)
사용자가 독서 과정 중 특정 페이지에 대한 한줄 감상을 기록하고, 다른 사용자가 동일한 책을 읽을 때 해당 페이지 이전에 작성된 한줄평을 확인할 수 있는 프로그램 개발을 목표로 합니다.

* 실시간 교감: 독서 중 특정 문장이나 장면에서 느낀 생각을 즉각적으로 공유
* 스포일러 방지: 현재 읽고 있는 페이지를 기준으로 이전 감상만을 제공하여 자연스러운 독서 흐름 유지
* 독서 동기 부여: 타인의 반응과 공감을 통해 지속적인 독서 흥미 및 유대감 형성


## 2. 클래스 다이어그램 (Class Diagram)
![시스템 클래스 다이어그램](./images/class_diagram.png)

* Book: 도서 정보 관리 (ID, 제목, 전체 페이지 등 정보 포함)
* Review: 페이지별 한줄평 기록 및 사용자 공감 데이터 저장
* User: 사용자 계정 정보 및 권한 관리
* Controller: Library 및 Login 로직을 제어하며 비즈니스 로직 수행
* InputValidator: 데이터 입력 시 유효성 검사 및 예외 처리 전담

---

## 3. 주요 기능 (Key Features)

* 책 관리 기능: 도서 제목 검색 및 DB 내 정보가 없는 경우 신규 도서 직접 등록
* 한줄평 등록 기능: 현재 읽고 있는 페이지 번호와 함께 실시간 감상 저장
* 한줄평 조회 기능: 입력 페이지 이하의 감상 중 가장 가까운 페이지의 데이터를 우선 제공
* 타임라인 뷰 (확장): 사용자가 원할 경우 현재 페이지 이전에 작성된 모든 한줄평을 목록 형태로 확인

---

## 4. 기술 스택 (Tech Stack)
* Frontend: React 기반 웹 클라이언트 (빌드 결과를 `wwwroot`에서 서빙)
* Backend: TypeScript + Node.js (Express), JWT 인증
* Database: PostgreSQL 연동을 통한 도서 및 리뷰 데이터 CRUD 구현
* Data Handling: 객체 지향적 구조를 기반으로 한 효율적인 데이터 관리
* UI: 직관적인 검색 및 입력 인터페이스 구성

---

## 웹 실행 방법 (React 전환)

현재 저장소의 웹 백엔드는 `src/Program.ts`의 **TypeScript/Express**입니다. ASP.NET Core 웹 프로젝트는 없으며, .NET 솔루션에는 `Sync.WinForms`만 있습니다. 이번 전환은 API·JWT·PostgreSQL·WinForms를 유지하고 기존 `wwwroot/index.html`의 웹 UI를 React + Vite + JavaScript로 옮겼습니다.

### 소스와 빌드 결과

- `frontend/src/App.jsx`: 로그인 세션, 메뉴, 화면 전환, 알림
- `frontend/src/pages/`: 로그인/회원가입, 내 책장, 검색, 상세·한줄평, 내 감상평
- `frontend/src/components/UI.jsx`, `styles.css`: 재사용 UI 및 기존 디자인/모바일 배치
- `frontend/src/api.js`: 같은 origin의 `/api` 요청, Bearer 인증, JSON/텍스트/빈 응답 및 오류 처리
- `frontend/src/App.test.jsx`: React DOM 상호작용 회귀 테스트 (실제 DB·브라우저 검증과 별개)
- `wwwroot/index.html`, `wwwroot/react-assets/`: **Vite 생성 결과**. 직접 편집하지 말고 소스를 수정한 뒤 다시 빌드합니다. 기존 정적 파일 보존을 위해 Vite는 `wwwroot` 전체를 삭제하지 않습니다.
- `dist/`: 기존 TypeScript 백엔드 빌드 결과

### 최초 설치 (PowerShell)

Node.js **22.12 이상**과 기존 PostgreSQL DB가 필요합니다. .NET 8 SDK는 WinForms 빌드 확인에만 필요합니다.

```powershell
Set-Location C:\project\BookService\BookService-frontend
npm ci
npm --prefix frontend ci
```

서버는 환경변수로만 설정합니다. 루트 `.env.example`을 `.env`로 복사하고 값을 채우면 로컬에서 자동으로 읽으며, 이미 설정된 환경변수가 우선합니다. `appsettings.json`은 사용하지 않습니다. 주요 변수는 `ConnectionStrings__DefaultConnection`, `Jwt__Key`, `Aladin__TtbKey`, `Kakao__RestApiKey`, `Resend__ApiKey`, `Resend__From`, `Google__ClientId`, `Google__ClientSecret`, `Google__RedirectUri`, `OAuth__AllowedRedirectOrigins`, `PORT`입니다. 비밀정보는 `frontend/`, `VITE_*`, Git 또는 배포 웹 파일에 복사하지 마세요. 루트와 하위의 `.env`, `.env.*`는 무시하며, 비밀값 없는 `.env.example`만 추적합니다.

### 개발 실행

터미널 1 — 기존 DB의 스키마가 이미 준비된 경우, 마이그레이션 없이 API 실행:

```powershell
Set-Location C:\project\BookService\BookService-frontend
$env:SKIP_DB_MIGRATIONS = 'true'
npm run dev
```

터미널 2 — React/Vite 실행:

```powershell
Set-Location C:\project\BookService\BookService-frontend
npm run dev:web
```

- 웹 개발: <http://127.0.0.1:5173>
- API 및 기존 정적 웹: <http://localhost:8080>
- API 문서: <http://localhost:8080/swagger>
- Vite의 `/api` 프록시 기본 대상은 실제 백엔드 기본 주소 `http://localhost:8080`입니다. 백엔드 `PORT`를 바꾼 경우 `frontend/.env.example`을 `frontend/.env.local`로 복사해 `API_PROXY_TARGET=http://localhost:변경한포트`를 지정하고 Vite를 재시작하세요. 이 설정은 Vite 서버 설정에서만 읽습니다.
- Vite preview는 API 프록시를 제공하지 않습니다. 운영 연동 확인은 아래처럼 백엔드에서 진행하세요.

### 운영 빌드와 실행

```powershell
Set-Location C:\project\BookService\BookService-frontend
npm run build:all
$env:SKIP_DB_MIGRATIONS = 'true'
npm start
```

<http://localhost:8080>에서 Express가 `wwwroot`의 React 빌드를 같은 origin으로 제공합니다. `npm run build`는 **백엔드만** 빌드하며, `npm run build:web`는 웹만 빌드합니다. Dockerfile은 React를 빌드한 뒤 생성된 `wwwroot`와 백엔드 `dist`를 런타임에 복사합니다. `appsettings.json`을 복사하지 않으며, 실행 시 환경변수를 주입해야 합니다.

`SKIP_DB_MIGRATIONS=true`는 스키마 변경 없이 서버를 시작하기 위해 추가한 유일한 백엔드 설정입니다. 지정하지 않으면 기존처럼 시작 시 `src/Migrations`를 자동 적용합니다. 새 DB 준비가 필요한 경우에만 별도로 기존 마이그레이션을 검토하세요. 이번 검증에서는 초기화·마이그레이션을 실행하지 않았습니다.

ASP.NET Core가 별도로 존재하는 환경에서도 생성된 `wwwroot`는 정적 파일로 제공할 수 있지만, 현재 저장소에는 해당 호스트가 없으므로 ASP.NET Core 제공 동작은 검증 대상이 아닙니다.

### 유지한 기능과 제한

- 로그인, 입력 검증, 오류 표시, 기존 `localStorage`의 `token`/`user` 키와 7일 JWT 유지, 로그아웃. 인증 API에는 로그아웃·refresh 엔드포인트가 없으므로 클라이언트 저장값을 제거합니다. 현재 로그인 세션의 요청이 401이면 로그인 화면으로 복귀합니다. 로그아웃·재로그인 이전 세션의 응답은 현재 세션을 만료시키거나 화면을 갱신하지 않습니다. 같은 계정과 토큰으로 재로그인해도 별도 세션으로 구분합니다.
- 회원가입 화면의 이메일 인증코드 발송·확인 및 Google 로그인 UI는 아직 연결되지 않았습니다. 백엔드는 가입 전에 이메일 인증을 요구하므로 현재 화면만으로 신규 가입을 완료할 수 없습니다. 아래 인증 API 흐름은 서버 구현이며, 웹 연결은 별도 할 일입니다.
- 내 책장 목록/표지/제목/저자/진행률, 제거 확인창, 도서 상세 이동
- 카카오 검색, Enter 검색, 결과 카드, ISBN13으로 책장 추가. 기존 서버의 **최대 3권** 및 중복 제한 유지
- 현재 페이지 저장, 저장된 페이지 이하의 가까운 한줄평 최대 5개, 페이지/감상 등록 및 관련 화면 갱신. 총 페이지 수 0은 기존처럼 미상으로 취급합니다.
- 한줄평 작성 페이지는 **저장된 현재 페이지 이하**여야 합니다. 입력만 바꿔서는 허용되지 않으며 진행도를 먼저 저장해야 합니다. 진행률 저장 후 서버 응답을 기준으로 조회를 갱신합니다.
- 내 감상평의 책/페이지/작성일, 로딩/빈 결과/오류/성공 안내
- 기존 색상·글꼴·카드 구성 유지. 760px 이하에서 메뉴와 상세 화면을 한 열로 배치

직접 도서 등록 및 다른 사용자의 전체 타임라인 UI는 설계/확장 범위입니다. `/api/review/closest`, `/api/review/timeline` 등 기존 API는 유지합니다. 개인 감상 기록은 월별로 표시하며 독서 상태 탭·추천·커뮤니티는 구현하지 않았습니다. 기존 `Sync.WinForms`와 `MemoApp.sln`은 보존하며 .NET 웹 백엔드는 없습니다.

### 검증

```powershell
npm --prefix frontend test
npm run build:all
dotnet build MemoApp.sln --nologo
```

아래는 2026-10-16의 과거 검증 기록이며, 최신 main 통합본이나 현재 회원가입 화면의 동작을 보장하지 않습니다:

- 프론트엔드/서버 의존성 설치 및 프로덕션 빌드 성공
- React DOM 회귀 테스트: 가입 확인 검증, 토큰 저장/로그인 복구/로그아웃, Enter 검색·추가·삭제 확인창, 저장 진행률 기준 스포일러 제한·조회 갱신·내 감상, 손상된 저장값 및 401 처리
- 실제 기존 서버·PostgreSQL·알라딘을 이용한 API 흐름 성공: 테스트 계정 가입 → 로그인 → 검색 → 책장 추가 → 진행률 저장 → 한줄평 작성/조회 → 내 감상 → 책장 제거 → 토큰 없는 요청의 401. Vite 프록시와 백엔드의 운영 HTML/JS/CSS 제공도 확인
- 중복 추가, 총 페이지 초과, 미래 페이지 한줄평 작성 거부 및 조회 `page <= currentPage`, 최대 5개 조건 확인
- .NET 솔루션 빌드 성공. 현재 .NET 백엔드는 없고, 기존 WinForms `LoginForm.cs`에서 CS8765 경고 3개 발생
- 브라우저 연결이 제공되지 않아 실제 브라우저 클릭 흐름과 **PC/모바일 시각 배치**는 미검증. 반응형 CSS 및 DOM 테스트를 실제 시각 검증으로 간주하지 않음
- 검증 과정의 테스트 계정 `react-check-1792126644527@example.invalid` 및 한줄평 1개가 DB에 남습니다. 해당 계정의 책장은 API로 비웠으며, DB 데이터 삭제·초기화는 하지 않았습니다. 테스트 암호·토큰은 저장하지 않았습니다.

세션 회귀 검증은 모의 HTTP 응답으로 이전 세션의 지연된 성공·실패·401, 같은 토큰 재로그인 및 현재 세션의 401 처리를 확인합니다. 실제 DB 쓰기·마이그레이션·외부 서비스 호출 없이 실행할 수 있습니다.

### 인증 흐름
**이메일 회원가입** (가입 전 이메일 인증 필수)
1. `POST /api/auth/email/send-code` `{ email }` → 6자리 코드 메일 발송 (10분 유효, 재발송은 60초 후)
2. `POST /api/auth/email/verify` `{ email, code }` → 5회 틀리면 코드 무효
3. 인증 후 30분 안에 `POST /api/auth/register`

`Resend__ApiKey`가 없으면 메일을 보내지 않고 서버 콘솔에 코드를 출력합니다 (로컬 개발용).

**Google 로그인** (웹 리디렉트)
1. 웹이 `GET /api/auth/oauth/google/start?redirect_uri=<웹 콜백 주소>&state=<임의값>` 으로 이동합니다.
2. Google 로그인 후 브라우저가 `redirect_uri?code=...&state=...` 로 돌아옵니다 (실패 시 `?error=...`). 웹은 state가 보낸 값과 같은지 확인합니다.
3. `POST /api/auth/oauth/exchange` `{ code }` → 일반 로그인과 같은 `AuthResponse` (코드는 1회용, 1분 유효)

`redirect_uri`는 서버 자신(`Google__RedirectUri`와 같은 origin), `OAuth__AllowedRedirectOrigins`에 등록한 주소, 로컬 개발용 `http://localhost`만 허용됩니다.
같은 이메일로 가입된 계정이 있으면 그 계정에 연결되고, 없으면 새로 가입됩니다. Google 콘솔의 "승인된 리디렉션 URI"에 `Google__RedirectUri` 값을 등록해야 합니다.
