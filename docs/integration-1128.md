# 11월 28일 main과 UI UX 통합

11월 28일 main을 기준으로 개인 메모 서버 연결, 한줄평·별점 통합 입력과 캐릭터 디자인을 반영했다. main의 베스트 화면, 홈 캐러셀, 서버 추천 정렬, 검색·독서 진행도·목록 편집 기능은 유지한다.

## 개인 메모

- 저장된 메모의 기준 테이블은 main의 `PrivateBookMemos`다. 상세와 감상 기록의 개인 메모 탭이 같은 테이블을 사용한다.
- 기존 `GET /api/memos/:bookId` 배열 응답, `POST /api/memos/:bookId`, `DELETE /api/memos/:bookId/:memoId`는 유지한다. POST도 본문 5,000자·페이지 검증을 적용한다.
- `GET /api/memos`는 현재 계정의 메모를 도서별로 묶어서 반환한다. 초안은 제외하고 책장에서 제거한 도서도 포함한다.
- `GET /api/memos/:bookId/state`는 `{version, draft, memos}`를 반환한다. 이 응답의 메모 ID는 문자열이다.
- `PUT /api/memos/:bookId`는 `{version, type, ...}`를 받는다. `type`은 `save`, `draft`, `delete`, `import`다. 버전이 다르면 409를 반환하고 입력을 보존한다.
- 새 메모·초안·브라우저 가져오기는 책장에 담긴 도서만 허용한다. 기존 메모의 조회·수정·삭제는 책장에서 제거한 뒤에도 본인이 할 수 있다.
- 브라우저의 예전 메모는 도서 상세에서 내용을 확인하고 가져온다. 원본 브라우저 저장본은 지우지 않고 같은 ID를 중복으로 가져오지 않는다. 한 번의 가져오기는 최대 100개다.
- 모바일 메모 접기는 유지한다. 임시저장 버튼으로 초안을 서버에 저장하며 자동저장은 아니다. 저장하지 않은 변경은 앱 메뉴 이동 및 탭 종료 때 안내한다.

## 한줄평과 별점

`POST /api/review-submissions`는 `{requestId, bookId, page, content, halfStars}`를 받는다. 한줄평은 페이지별로 여러 건, 별점은 계정당 책별 한 건이다.

- 한줄평만 등록하면 `halfStars`를 null로 보내 기존 별점을 유지한다.
- 별점만 등록하면 `content`는 빈 문자열, `page`는 null이다.
- 별점은 0.5~5점이며 API의 `halfStars`는 1~10 정수다. 기존 책장·진행도 자격 검사를 유지한다.
- 한 요청의 한줄평 생성과 별점 변경은 같은 트랜잭션이다. 한쪽 실패 시 모두 롤백한다.
- UUID `requestId`와 처리 결과를 저장해 응답 유실 후 같은 입력으로 재시도해도 한줄평이 중복되지 않는다. 같은 키로 입력을 바꾸면 409다.
- 기존 별점 API와 페이지별 공개 한줄평·스포일러 제한은 유지한다.

## 데이터베이스 적용

기존 main 마이그레이션은 수정하지 않았다. 새 파일은 `20261128120000_IntegratePrivateMemos`다.

1. `PrivateBookMemos`에 클라이언트 식별자와 수정 시각을 추가한다.
2. 계정·도서별 초안과 버전을 저장할 `PrivateBookMemoDrafts`를 추가한다.
3. 일괄 평가 등록의 중복 방지용 `ReviewSubmissions`를 추가한다. juyoung에서 이미 만들어졌으면 유지한다.
4. juyoung의 `PrivateMemoStates`가 있는 DB에서는 메모와 초안을 새 구조로 옮긴다. 수정 중인 초안의 기존 메모 ID도 연결한다. 원본 테이블은 삭제하지 않는다.

`down`은 비어 있다. 데이터 통합을 자동으로 되돌리면 사용자 초안이 유실될 수 있기 때문이다. 실제 적용 전에는 DB 백업과 미적용 마이그레이션 목록을 확인해야 한다.

팀 DB에는 이 작업에서 접속하거나 마이그레이션을 실행하지 않았다. 설정된 개발 DB에서 실행할 명령은 다음과 같다.

```powershell
npm.cmd ci
npm.cmd --prefix frontend ci
npm.cmd run build:all
npm.cmd run migrate
$env:SKIP_DB_MIGRATIONS = 'true'
npm.cmd start
```

`migrate`는 모든 미적용 마이그레이션을 실행한다. 실제 DB·JWT·Google·외부 API 설정은 기존 팀 환경을 사용하고 Git에 커밋하지 않는다.

## 검증

```powershell
npm.cmd run build:all
npm.cmd test
npm.cmd --prefix frontend test
```

`tests/uiux-integration.test.cjs`는 개발 의존성 PGlite로 PostgreSQL SQL을 메모리에서 실행한다. main의 전체 스키마와 새 마이그레이션, juyoung 데이터 보존, 메모 상세·이력 공유, 계정 권한, 페이지·길이 검증, 버전 충돌, 브라우저 가져오기 중복 방지, 평가 저장 롤백과 재시도를 검사한다. 운영 PostgreSQL·Google 로그인·정보나루 실연동을 대체하지 않는다.

PC 1440px와 모바일 390px에서 임시 메모리 DB로 화면을 확인했다. 메모 저장·수정 후 개인 메모 탭 반영, 상세 재진입 시 초안 복원, 모바일 접기, 한줄평·별점 동시 저장과 베스트 화면 이동을 확인했다. 화면 검증용 서버·가상 데이터는 제품 코드에 포함하지 않는다.

## 디자인

홈 대표 영역, 책장 제목 옆, 메모 제목 옆에 원본 캐릭터를 배치한다. 원본 색을 흐리게 만드는 합성·투명 마스크는 사용하지 않는다. 좌우에는 옅은 SVG 숲 장식만 남기며 1280px 이하에서는 숨긴다. 최신 main의 도서 목록과 캐러셀 레이아웃을 바꾸지 않는다. 로고 아래 소개 문구와 07번 요정 장식은 포함하지 않는다.
