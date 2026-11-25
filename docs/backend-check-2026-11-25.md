# 개인 메모·별점·정보나루·완독 및 미열람 리뷰 검증

검증일: 2026-11-25 (한국 시간). 소스: main `77e9d4d`. 운영 대상: https://bookmarked-6djh.onrender.com.

운영 DB는 읽기 전용으로만 조회했다. 운영 인증을 우회하거나 테스트 계정을 삽입하지 않았다. 변경을 동반하는 기능 검사는 새 로컬 PostgreSQL 18 인스턴스에서 수행하고 인스턴스를 종료했다.

## 1. 결과

| 항목 | 확인 결과 | 남은 작업 |
| --- | --- | --- |
| 개인 메모 | 프론트 localStorage, 서버 테이블·API는 이미 구현 및 운영 DB 반영 | 프론트 연결·기존 데이터 이관·길이/개수/총량 제한 |
| 별점·한줄평 | 별점은 책장 등록 + 저장된 현재 페이지 > 0. 한줄평 없이 등록 가능 | 데이터 수명 차이 때문에 현재 API 분리 유지 권고. 통합안은 아래 미구현 제안 |
| 정보나루 장르 | 국내/해외 소설 조회 모두 인증키 미설정 오류 | Render `Data4Library__AuthKey` 등록 후 재배포·재검증 |
| 월간 인기 도서 | `/api/monthly`, `/api/best?tab=monthly` 모두 503. 운영 월간 캐시 0건 | 키 등록 후 최초 수집과 이전 달 fallback 구분 확인 |
| 완독 지속성 | 독립 DB의 수동/페이지 기반 완독·새 DB 연결 및 새 앱 세션에서 상태 유지 | 운영 Google 로그아웃→재로그인은 미검증 |
| 미열람 리뷰 | 독립 DB·HTTP에서 페이지 변조 제한과 인증 확인 통과 | 명시적 스포일러 동의는 허용하는 정책. 운영 인증 세션으로 동일 검사 필요 |

원본: [운영 API](verification/2026-11-25-public.json), [운영 DB 집계](verification/2026-11-25-db.json), [독립 DB 검사 26개](verification/2026-11-25-local.json).

## 2. 개인 메모 DB 및 용량

### 현재 구현

- `frontend/src/components/PrivateBookMemo.jsx`, `privateBookMemos.js`: 메모·임시저장·감상 기록 내 메모 이력이 localStorage를 사용. 서버 API를 호출하지 않음.
- 마이그레이션 `20261124120000_AddPrivateBookMemos`와 `/api/memos`는 이미 존재. 별도 테이블을 중복 생성할 필요 없음.
- 운영 DB에 `PrivateBookMemos` 존재, 현재 0건, 테이블+인덱스 등 할당량 24,576 bytes.

| 컬럼 | 타입 | 제약 |
| --- | --- | --- |
| Id | integer identity | PK |
| UserId | integer | Users FK, 사용자 삭제 시 CASCADE |
| BookId | integer | Books FK, 책 마스터 삭제 시 CASCADE |
| Content | text | NOT NULL, btrim(Content) 비어 있지 않음 |
| Page | integer nullable | NULL 또는 > 0 |
| CreatedAt | timestamptz | NOT NULL, 기본 now() |

`(UserId, BookId, Id)` 인덱스가 있으며 GET/DELETE는 인증 사용자의 소유권으로 제한된다. 저장은 해당 사용자의 책장 등록 여부를 검사한다. UserBooks가 아닌 Books FK이므로 책장 제거 후 메모 자체는 유지되는 구조다. 수정 API·UpdatedAt·이관 중복 방지 키는 아직 없다. API에서 전체 페이지 초과 검증도 현재 없다.

### 한계와 권장 정책 (미구현 제안)

- localStorage는 origin별 통상 5 MiB이고 다른 앱 저장값과 함께 사용한다. 계정/책별 5 MiB가 아니다. 비공개 모드·브라우저 설정·삭제에 영향을 받는다. [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)
- PostgreSQL 18 필드의 이론상 최대는 1 GB지만 이를 서비스 입력 제한으로 사용하면 안 된다. [PostgreSQL 한계](https://www.postgresql.org/docs/18/limits.html)
- 운영 DB 전체 크기: 9,074,367 bytes (약 8.65 MiB). SQL로 실제 Render 요금제/할당량은 확인하지 못했다. Free 요금제라면 전체 DB 1 GB 제한이며, 메모 전용 공간이 아니다. [Render 공식 제한](https://render.com/docs/free)
- 현재 서버에는 메모 1건 길이·계정별 총량·개수 제한이 없다. 기본 JSON 파서 제한은 별도의 HTTP 요청 제한일 뿐 계정 저장 용량 제한이 아니다. GET은 페이지네이션 없이 전체 반환한다.
- 제안: 메모 1건 5,000 Unicode code points 및 UTF-8 16 KiB 이내, 책당 100건, 계정당 1,000건 및 내용 합계 5 MiB 이내. 이 수치는 팀 합의가 필요한 제품 정책이며 지금 적용된 제한이 아니다.
- 동시 저장도 제한을 지키도록 사용자 단위 잠금/트랜잭션과 서버 검증 필요. 문자 수와 `octet_length` 바이트를 구분하고, 초과 시 명확한 4xx 응답을 정의한다. 읽기는 커서 기반 50건씩 권고.
- 1,000명에게 내용 5 MiB씩 허용하면 내용만 약 4.88 GiB가 필요하므로 Free 1 GB로 최대치 보장은 불가능하다. 평균 내용 2 KiB × 10만 건이면 약 195 MiB이며 실제 할당은 행·인덱스·TOAST 등으로 더 커진다. 실측 후 quota/요금제를 정한다.

### 프론트 연결 전제

현재 `GET /api/memos/:bookId` → 200 배열, `POST` `{content,page}` → 201 메모, `DELETE /api/memos/:bookId/:memoId` → 204. 로그인 필수, no-store. 서버에는 UserId를 클라이언트가 지정하지 않는다.

현재 프론트 props에 api 전달을 추가하고, localStorage의 `.saved.v3` 저장 목록을 서버 목록으로 전환해야 한다. 감상 기록 페이지의 `readMemoHistory()`도 함께 변경해야 한다. 임시저장은 로컬로 유지할 수 있다. 기존 메모는 사용자 동의 후 업로드하되 서버 ID/원본 UUID 매핑과 중복 방지 키를 먼저 설계한다. **성공 응답 전에 로컬 원본을 삭제하지 않는다.** 책장에 없는 과거 메모를 어떻게 이관할지도 결정해야 한다. 현재 API는 이관 일괄 처리·전체 메모 목록·중복 방지를 제공하지 않는다.

## 3. 별점·한줄평 프론트 전달안

현재 API를 분리 유지하는 것을 권고한다. 별점은 사용자/책당 1개이고 한줄평은 같은 책의 여러 페이지에 여러 개 작성하므로 수명과 갱신 단위가 다르다. 한줄평 삭제와 별점 취소를 서로 연동하지 않는다.

| 현재 API | 조건·동작 |
| --- | --- |
| PUT /api/ratings/:bookId `{halfStars}` | 인증 + 본인 책장 + CurrentPage > 0. 정수 1~10을 0.5~5.0점으로 변환. 잘못된 점수 400, 자격 없음 403 |
| GET /api/ratings/:bookId | averageRating/myRating 조회, no-store |
| DELETE /api/ratings/:bookId | 본인 별점만 취소 |
| POST /api/review `{bookId,page,content}` | 본인 책장 + 1 ≤ page ≤ 저장된 CurrentPage, 전체 페이지를 알면 그 이하. 비공개 글은 개인 메모로 안내 |

수동 완독만 표시하고 CurrentPage=0이면 현재 별점 조건을 만족하지 않는다. 완독 사용자에게도 별점을 허용하려면 서버의 INSERT 조건과 프론트 `canRate={book.currentPage > 0}`를 같이 바꿔야 한다. 이번에는 이 정책을 바꾸지 않았다.

### 통합 저장을 선택할 경우의 제안 계약 (구현·배포되지 않음)

기존 `/api/review` 응답을 변경하지 않고 별도 `POST /api/reading-records`를 신설한다.

```json
{"bookId":7,"page":10,"content":"한줄 감상","halfStars":8}
```

- `halfStars` 생략: 기존 별점 유지. 제공하면 정수 1~10만 허용. null은 오류로 처리해 삭제와 혼동하지 않게 한다.
- 자격·본문·페이지·점수 검증을 먼저 하고, 하나의 DB 트랜잭션에서 리뷰 INSERT와 별점 UPSERT를 수행한다. 실패하면 둘 다 롤백한다. 별도 Pool 쿼리 두 개를 연속 호출하는 방식은 원자성을 보장하지 않는다.
- 성공 201: `{review: ReviewDto, rating: BookRating | null}`. 별점을 생략하면 rating은 null이며 클라이언트는 기존 별점을 지우지 않는다.
- 입력 오류 400, 인증 없음 401, 별점 등록 자격 없음 403. Idempotency-Key와 사용자별 중복 방지 저장소를 추가해 재시도 시 리뷰가 중복 생성되지 않게 한다.
- 프론트는 제출 중 중복 클릭 차단, 성공 후 리뷰·별점·추천 캐시 갱신, 실패 시 입력 보존을 적용한다. 기존 PUT/DELETE 별점과 POST 리뷰 API는 계속 지원한다.

이는 프론트 구현자가 검토할 계약 초안이며 실제 API 변경/메시지 전달 완료를 뜻하지 않는다. API 통합을 선택하지 않았으므로 새 API 구현은 보류했다.

## 4. 정보나루 배포 검증

| 실제 요청 | 응답 |
| --- | --- |
| GET /api/monthly | 503, 아직 월간 인기 도서를 불러오지 못함 |
| GET /api/best?tab=monthly | 503, 동일 |
| GET /api/library/browse?region=domestic&genre=소설 | 400, Data4Library__AuthKey 미설정 |
| GET /api/library/browse?region=foreign&genre=소설 | 400, 동일 |
| GET /api/best?tab=genre&genre=문학 | 503, 동일 |

인증키는 국립중앙도서관 `Nl__CertKey`와 별개이며 서버의 `Data4Library__AuthKey`에 등록해야 한다. 로컬 `.env`에도 현재 해당 키는 없다. 키는 발급받은 실제 값이어야 하며 예제 키를 넣지 않는다. [정보나루 공식 API 안내](https://www.data4library.kr/apiUtilization)

운영 `MonthlyPopularBooks`는 0건이다. 정상 시 2026-10 자료를 받아야 하며, 과거 달 fallback은 200이어도 현재 달 수집 성공으로 판정하면 안 된다. 동시 요청은 inFlight로 묶고 월별 DB 캐시, 장르 조회는 12시간 메모리 캐시를 쓴다. 응답 성공과 실제 수집 월·건수를 함께 확인해야 한다.

`render.yaml`에 빠져 있던 키 입력 선언을 추가했다. 이는 운영 서비스에 비밀값을 등록한 것이 아니다. Render 관리 도구·API 키는 현재 세션에 없으므로 실제 환경변수 등록은 수행하지 못했다. 등록 후 위 5개 요청의 200·비어 있지 않은 결과·월간 month와 DB 캐시를 재검증한다.

## 5. 완독·미열람 리뷰 검증 범위

독립 PostgreSQL 18에 최신 16개 마이그레이션 적용 후 테스트 사용자·책·리뷰를 생성했다. 서비스 및 실제 Express HTTP 합계 26개 검사 통과. Google 인증 제공자 호출은 포함하지 않는다.

- 수동 완독과 총 페이지 도달 방식의 완독 확인. DB 연결을 종료한 뒤 새 Pool·AuthService로 앱 세션을 새로 발급해 같은 완독 상태 확인.
- 완독 상태에서는 전체 리뷰 조회 허용. 다시 Reading으로 변경하면 미열람 제한이 재적용됨.
- near/timeline/closest에 currentPage=2147483647을 보내도 저장된 진행도와 LEAST로 제한. 내용 누출 없음.
- 미열람 미리보기는 id/page만 반환. 동의 없는 reveal은 HTTP 400, 토큰 없는 조회는 401, 미열람 댓글은 reveal 옵션 없으면 404.
- 본인 책장에 있으면 `{confirmed:true}` 명시 동의로 스포일러 본문 조회 가능. 댓글도 `?reveal=true`로 열람을 허용한다. 서버가 열람 이력을 저장해 차단하는 정책은 아니다. **미열람을 절대적으로 금지하는 요구라면 현재 계약을 변경해야 한다.**
- 별점 페이지 0 등록 거절, 페이지 저장 후 리뷰 없이 별점 가능, 점수 범위 검증, 별점 삭제 후 리뷰 유지 확인.
- 개인 메모의 사용자 격리·타인 삭제 차단·본인 책장 없는 메모 저장 거절 확인.

운영 `/api/auth/login`은 실제 404이며 최신 소스에도 이메일 로그인은 제거됐다. 과거 임시 비밀번호로 운영 재로그인 테스트를 수행할 수 없다. 운영 Google 재로그인 및 인증된 운영 HTTP 검사는 **미완료**다. 임의 JWT 발급·계정 변경으로 이를 대체하지 않았다.
