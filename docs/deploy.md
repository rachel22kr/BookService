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
| 무료 DB는 생성 후 30일 뒤 만료 | 데이터 삭제 | 베타 기간에는 충분. 그 뒤에도 쓰려면 유료 DB로 변경 |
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

- [ ] 카카오 키 입력 후 검색 확인 (3장)
- [ ] Google 리디렉션 URI 등록 후 배포 주소에서 Google 로그인 확인
- [ ] 휴대폰에서 접속해 가입 → 검색 → 책장 추가 → 진행도 → 한줄평 → 반응 → 추천까지 한 번 진행
- [ ] (키를 받았다면) `Nl__CertKey` 입력 후 Render **Shell**에서 `npm run backfill:books` 1회 실행
- [ ] 성능 재측정 (`docs/performance-report.md` 6장). 운영 DB가 아닌 별도 테스트 DB에서 할 것

## 6. 문제가 생기면

- 배포 실패: Render **Events**에서 빌드 로그 확인. 로컬에서 `docker build .`이 되는지 먼저 확인
- 이전 버전으로 되돌리기: Render **Events** → 이전 배포의 **Rollback**
- 서버는 뜨는데 500: **Logs**에서 오류 확인. 환경변수 이름 오타(`__` 두 개)가 흔한 원인
