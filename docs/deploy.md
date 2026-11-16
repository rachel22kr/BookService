# 배포 가이드 (Render)

WBS 1.3.2.1 · 작성 하성연

서버 1개(Docker 이미지, React 화면 포함)와 PostgreSQL 1개를 Render 무료 요금제에 올린다. 설정은 저장소 루트의 `render.yaml`에 있다.

## 1. 구조

| 구성 | 내용 |
| --- | --- |
| 웹 서비스 `sync` | `Dockerfile`로 빌드. 프론트를 빌드해 `wwwroot`에 넣고 Express가 API와 화면을 함께 제공 |
| DB `sync-db` | PostgreSQL 17. 서버가 시작할 때 마이그레이션을 자동 적용 |
| 자동 배포 (CD) | `main`에 병합되고 GitHub Actions CI가 통과하면 Render가 새로 빌드·배포 (`autoDeployTrigger: checksPass`) |
| 상태 확인 | `/swagger/v1/swagger.json`이 응답하지 않으면 새 버전으로 전환하지 않음 |

## 2. 처음 한 번 설정

1. [Render](https://render.com)에 GitHub 계정으로 로그인 → **New → Blueprint** → `rachel22kr/BookService` 선택
2. `render.yaml`을 읽어 서비스와 DB를 보여준다. 직접 입력할 값(아래 표)을 넣고 **Apply**
3. 첫 배포가 끝나면 주소(예: `https://sync-xxxx.onrender.com`)가 나온다. 이 주소로 아래 Google 설정을 마무리한다

| 환경변수 | 값 | 필수 |
| --- | --- | --- |
| `ConnectionStrings__DefaultConnection` | 자동 (DB 연결) | 자동 |
| `Jwt__Key` | 자동 생성 | 자동 |
| `Kakao__RestApiKey` | 카카오 REST API 키 (로컬 `.env`와 같은 값) | 필수 (없으면 검색·책장 추가 불가) |
| `Nl__CertKey` | 국립중앙도서관 인증키 | 선택 (없으면 페이지 수 0·장르 없음) |
| `Resend__ApiKey` | Resend API 키 | 선택 (없으면 인증코드가 서버 로그에만 찍힘) |
| `Resend__From` | 인증한 도메인의 발신 주소. 도메인이 없으면 비워둠 | 선택 |
| `Google__ClientId`, `Google__ClientSecret` | Google OAuth 클라이언트 | 선택 (없으면 Google 로그인 버튼이 503) |
| `Google__RedirectUri` | `https://<배포 주소>/api/auth/oauth/google/callback` | Google 로그인 시 필수 |

Google Cloud Console → OAuth 클라이언트 → **승인된 리디렉션 URI**에 `Google__RedirectUri`와 같은 값을 추가한다. 화면과 서버가 같은 주소라 `OAuth__AllowedRedirectOrigins`는 필요 없다.

## 3. 배포 후 확인

```bash
BASE=https://<배포 주소>
curl -s -o /dev/null -w "%{http_code}\n" $BASE/                        # 200 (화면)
curl -s -o /dev/null -w "%{http_code}\n" $BASE/api/mybooks              # 401 (로그인 필요)
curl -s "$BASE/api/library/search?keyword=%ED%95%B4%EB%A6%AC" | head -c 200  # 카카오 검색 결과
```

Render 화면의 **Logs**에서 `Applying migration ...`과 `Now listening on`이 보이면 정상이다.

## 4. 무료 요금제 제약

| 제약 | 영향 | 대응 |
| --- | --- | --- |
| 15분 동안 요청이 없으면 서버가 잠듦 | 다음 첫 요청이 30~60초 걸림 | 베타 시작 전에 한 번 접속해 깨워두기. 계속 필요하면 유료(Starter)로 변경 |
| 무료 DB는 생성 후 30일 뒤 만료 | 접근 중단, 이후 14일 유예 뒤 삭제 | 베타 종료일과 만료일 확인 후 유료 전환 또는 이관 |
| 서버 1개 | Google 로그인 대기 상태가 메모리에 있어 재배포 순간 진행 중인 로그인은 실패 | 다시 로그인하면 됨 |

## 5. 베타테스트 전 체크리스트

### 가입 경로 (가장 중요)

지금 이메일은 Resend 테스트 모드라 **Resend 계정 주소 한 곳으로만** 메일이 간다. 다른 사람이 인증코드를 요청하면 `502 인증 메일을 보내지 못했습니다`가 나온다. 베타 참가자가 가입하려면 아래 중 하나가 필요하다.

| 방법 | 할 일 | 비고 |
| --- | --- | --- |
| A. Google 로그인으로 가입 (추천) | Google Cloud Console → OAuth 동의 화면 → **앱 게시(프로덕션)**, 또는 테스트 사용자에 참가자 Gmail 추가 (최대 100명) | 이메일·프로필만 요청하므로 게시할 때 Google 심사가 필요 없음 |
| B. 이메일 가입 | 도메인을 사서 Resend에 인증 → `Resend__From`을 그 도메인 주소로 | 도메인 비용·DNS 설정 필요 |
| C. 임시 | 참가자가 코드를 요청하면 운영자가 Render 로그(`[메일 미발송]`)에서 코드를 찾아 전달 | `Resend__ApiKey`를 비워야 함. 인원이 적을 때만 |

### 그 밖에

- [x] 배포 검색 확인: 2026-11-16 검색 30건 정상, 자세한 결과는 `performance-report.md` 7장
- [x] 배포 주소에서 Google 로그인 성공 (2026-11-16 사용자 확인)
- [ ] 휴대폰에서 접속해 가입 → 검색 → 책장 추가 → 진행도 → 한줄평 → 반응 → 추천까지 한 번 진행
- [x] 배포 ISBN 조회에서 국립중앙도서관 장르 반환 확인 (2026-11-16)
- [ ] 기존 책 정보 보정 1회 실행. 무료 웹 서비스는 Shell을 지원하지 않으므로 아래 대체 절차 사용
- [ ] 성능 재측정 (`docs/performance-report.md` 6장). 운영 DB가 아닌 별도 테스트 DB에서 할 것

## 6. 문제가 생기면

- 배포 실패: Render **Events**에서 빌드 로그 확인. 로컬에서 `docker build .`이 되는지 먼저 확인
- 이전 버전으로 되돌리기: Render **Events** → 이전 배포의 **Rollback**
- 서버는 뜨는데 500: **Logs**에서 오류 확인. 환경변수 이름 오타(`__` 두 개)가 흔한 원인


## 7. 실제 배포 확인 (2026-11-16)

- 공개 주소: https://bookmarked-6djh.onrender.com
- 서비스: `srv-dbt84ee7bikc73db22cg` / 전달받은 배포 ID: `dep-dbt84em7bikc73db22ug` (Render 관리 API로 커밋 매핑 확인은 못함)
- main `63513b0` GitHub CI: 백엔드 타입·빌드·테스트·빈 DB 마이그레이션, 프론트 테스트·빌드, Docker 빌드 모두 통과.
- 배포 HTML의 JS `index-CZqFEp50.js`, CSS `index-DCDzuFCa.css`가 해당 로컬 빌드와 일치하며 두 파일 모두 200.
- 홈·Swagger·DB 도서 목록 200, 로그인 없는 책장·취향 조회 401, 빈 검색어 400.
- 카카오 검색 30건 모두 정상. ISBN 2건의 국립중앙도서관 장르 반환 확인.
- Google 시작 302 및 `https://bookmarked-6djh.onrender.com/api/auth/oauth/google/callback` 설정 확인. 이후 사용자에게 실제 Google 로그인 성공 확인(2026-11-16). 참가자 허용 범위·게시 상태는 미검증.
- 자동 배포 설정은 `render.yaml`에 있지만 실제 서비스가 Blueprint로 관리되는지, CI 연동·health check가 적용됐는지는 대시보드에서 추가 확인 필요.

### 기존 책 정보 보정 (무료 서비스 대체 절차)

무료 Render 웹 서비스는 Dashboard Shell·SSH를 제공하지 않는다 ([공식 제약](https://render.com/docs/free)). 로컬에서 운영 DB의 **External Database URL**을 실행 환경에만 지정해 보정할 수 있다. Internal URL은 로컬 PC에서 사용할 수 없다. 운영 DB 접근 정보가 현재 작업 환경에 없어 아직 실행하지 않았다. 로컬 `.env`는 localhost DB를 가리켜 이를 운영 보정으로 사용하지 않는다.

1. Render PostgreSQL에서 External Database URL을 확인하고 외부 연결 허용 설정 확인.
2. 터미널의 비공개 입력으로 연결값을 받고, 기존 `.env`의 국립중앙도서관 키로 실행:

```zsh
npm run build
read -s 'sync_beta_db?Render External Database URL: '
ConnectionStrings__DefaultConnection="$sync_beta_db" npm run backfill:books
unset sync_beta_db
```

연결 문자열은 비밀값이므로 Git·문서·채팅에 저장하지 않는다. 스크립트는 기존 장르·페이지 수를 덮어쓰지 않고 없는 값만 채운다. 서지정보에도 값이 없으면 보정되지 않는다.

### 아직 필요한 수동 확인

- Google 콘솔: 승인 URI 일치 및 테스트 사용자 추가/게시 상태 확인.
- 실제 참가자 계정으로 로그인·검색·책장·진행도·리뷰·반응·추천·모바일 흐름 확인.
- 이메일 가입을 제공한다면 Resend 발신 도메인 인증 및 참가자 이메일 수신 확인. 기존 테스트 모드 기록만으로 현재 운영 메일 설정을 확정하지 않는다.
- DB 백업 및 만료일 확인. 무료 DB는 30일 후 접근 중단, 이후 14일 유예 뒤 삭제되므로 계속 사용할 경우 그 전에 유료 전환/이관.

### 사용자 확인 추가 (2026-11-16)

- Google 로그인 성공.
- 이메일 인증 발송은 실패 안내 표시. 서버 Logs의 `[메일 발송 실패]` 뒤 Resend 원인 메시지 확인 필요. 테스트 발신 도메인 제한·발신 도메인 미인증·API 키 권한 등은 로그 확인 전까지 확정하지 않음.


### 후속 검증 및 보류 (2026-11-16)

- Resend·도메인 구매는 사용자 요청으로 보류. 베타 가입은 Google 로그인 사용. 참가자별 Google 테스트 사용자/게시 상태는 별도 확인 필요.
- 새 로컬 PostgreSQL 인스턴스에서 전체 성능 스크립트 성공, Chrome PC·모바일 뷰포트의 가입·장르·추천·검색·책장·진행도·리뷰 CRUD·공감·재로그인 성공. 결과는 `performance-report.md` 8장 및 `verification/` JSON 참고.
- 실제 휴대폰·운영 로그인 후 저장·운영 DB 백업/만료·자동 배포 설정은 아직 확인되지 않음.
- 팀원 전달용: 반응 API 규격은 `api-spec.md` 5.1절, 취향·추천은 7장. `PUT/DELETE /api/review/:id/reactions/:type`, `GET /api/taste/me`, `PUT /api/taste/me/genres`, `GET /api/taste/recommendations`. 프론트 구현은 `Home.jsx`·`Profile.jsx`·`ReviewReactions.jsx`. 실제 메시지 발송은 하지 않음.
