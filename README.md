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

### 백엔드 실행 방법
Node.js 20.12 이상과 PostgreSQL이 필요합니다. 설정은 모두 환경변수로 받습니다 (`ConnectionStrings__DefaultConnection`, `Jwt__Key`, `Aladin__TtbKey`, `Resend__ApiKey`, `Resend__From`, `Google__ClientId`, `Google__ClientSecret`, `Google__RedirectUri`, `OAuth__AllowedRedirectOrigins`, `PORT`).
로컬에서는 `.env.example`을 `.env`로 복사해 값을 채우면 자동으로 읽힙니다. `.env`는 git에 올라가지 않습니다. 배포 환경(Render 등)에서는 같은 이름으로 환경변수를 등록하세요.

```bash
cp .env.example .env   # 값 채우기
npm install
npm run dev      # 개발 서버 (코드 변경 시 자동 재시작)
npm run build    # dist/ 로 컴파일
npm start        # 컴파일된 서버 실행 (기본 포트 8080)
```

* 서버 시작 시 DB 마이그레이션이 자동 적용됩니다 (`src/Migrations`, 기존 `__EFMigrationsHistory` 테이블과 호환).
* API 문서: `http://localhost:8080/swagger`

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

### 웹(React) 실행 방법
React + Vite 프론트엔드는 `frontend/`에 있고, 빌드 결과는 `wwwroot/`에 생성되어 Express가 같은 origin으로 서빙합니다.

* `frontend/src/App.jsx`: 로그인 세션, 메뉴, 화면 전환, 알림
* `frontend/src/pages/`: 로그인/회원가입, 내 책장, 검색, 독서·한줄평, 내 감상평
* `frontend/src/api.js`: 같은 origin의 `/api` 요청, Bearer 인증, 오류 처리
* `wwwroot/index.html`, `wwwroot/react-assets/`: **Vite 빌드 결과**. 직접 편집하지 말고 `frontend/` 소스를 수정한 뒤 다시 빌드합니다.

Node.js **22.12 이상**이 필요합니다.

```bash
npm ci
npm --prefix frontend ci

# 개발: 터미널 1(백엔드) + 터미널 2(프론트)
npm run dev          # http://localhost:8080 (API, Swagger)
npm run dev:web      # http://127.0.0.1:5173 (/api는 8080으로 프록시)

# 운영 빌드
npm run build:all    # 백엔드(dist/) + 웹(wwwroot/)
npm start            # http://localhost:8080 에서 API와 React 웹 함께 제공

# 프론트 테스트
npm --prefix frontend test
```

* 백엔드 포트를 바꾸면 `frontend/.env.example`을 `frontend/.env.local`로 복사해 `API_PROXY_TARGET`을 지정합니다 (Vite 서버 설정에서만 사용).
* 비밀값은 서버 `.env`에만 두고 `frontend/`, `VITE_*` 환경변수, 빌드 결과에 넣지 마세요.
* 이미 스키마가 준비된 DB에 마이그레이션 없이 서버를 띄우려면 `SKIP_DB_MIGRATIONS=true`를 지정합니다. 지정하지 않으면 시작 시 자동 마이그레이션합니다.
* Dockerfile은 React를 빌드한 뒤 생성된 `wwwroot`를 런타임 이미지에 복사합니다.
