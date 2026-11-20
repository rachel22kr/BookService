// Swashbuckle(AddSwaggerGen) 대체 - OpenAPI 문서
// /swagger 에서 UI, /swagger/v1/swagger.json 에서 문서 확인

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const arrayOf = (name: string) => ({ type: "array", items: ref(name) });
const json = (schema: object) => ({ content: { "application/json": { schema } } });
const ok = (schema?: object) => ({ 200: schema ? { description: "OK", ...json(schema) } : { description: "OK" } });
const intQuery = (name: string, def?: number) => ({
  name, in: "query", schema: { type: "integer", format: "int32", ...(def !== undefined ? { default: def } : {}) },
});
const strQuery = (name: string, required = false) => ({ name, in: "query", required, schema: { type: "string" } });
const reactionPath = [
  { name: "reviewId", in: "path", required: true, schema: { type: "integer", format: "int32" } },
  { name: "type", in: "path", required: true, schema: { type: "string", enum: ["like", "empathy"] } },
];
const bookIdPath = { name: "bookId", in: "path", required: true, schema: { type: "integer", format: "int32" } };

const str = { type: "string" };
const strNull = { type: "string", nullable: true };
const int = { type: "integer", format: "int32" };
const date = { type: "string", format: "date-time" };

export const swaggerDocument = {
  openapi: "3.0.1",
  info: { title: "MemoApp", version: "1.0" },
  paths: {
    "/api/Auth/register": {
      post: { tags: ["Auth"], requestBody: json(ref("SignupDto")), responses: ok(ref("AuthResponse")) },
    },
    "/api/Auth/login": {
      post: { tags: ["Auth"], requestBody: json(ref("LoginDto")), responses: ok(ref("AuthResponse")) },
    },
    "/api/auth/email/send-code": {
      post: { tags: ["Auth"], requestBody: json(ref("SendCodeDto")), responses: ok(ref("SendCodeResponse")) },
    },
    "/api/auth/email/verify": {
      post: { tags: ["Auth"], requestBody: json(ref("VerifyCodeDto")), responses: ok(ref("MessageResponse")) },
    },
    "/api/auth/oauth/google/start": {
      get: {
        tags: ["Auth"],
        description: "브라우저로 여는 주소. Google 로그인 후 redirect_uri(서버 자신, 허용된 웹 주소 또는 localhost)로 ?code=&state= 를 붙여 돌아감",
        parameters: [strQuery("redirect_uri", true), strQuery("state")],
        responses: { 302: { description: "Google 로그인 페이지로 이동" } },
      },
    },
    "/api/auth/oauth/exchange": {
      post: { tags: ["Auth"], requestBody: json(ref("OAuthExchangeDto")), responses: ok(ref("AuthResponse")) },
    },
    "/api/Library": {
      get: {
        tags: ["Library"],
        parameters: [strQuery("SearchKeyword"), strQuery("SortBy")],
        responses: ok(arrayOf("BookDto")),
      },
    },
    "/api/Library/search": {
      get: { tags: ["Library"], parameters: [strQuery("keyword", true)], responses: ok(arrayOf("BookSearchResultDto")) },
    },
    "/api/Library/lookup": {
      get: { tags: ["Library"], parameters: [strQuery("isbn", true)], responses: ok(ref("BookSearchResultDto")) },
    },
    "/api/library/books": {
      post: {
        tags: ["Library"],
        description:
          "도서 직접 등록 (로그인 필요). 이미 DB에 있으면 200 source=existing, 외부 API에 있는 ISBN이면 공식 정보로 201 source=external, " +
          "그 외 입력값으로 201 source=manual. 비정상 입력 400 { message, errors }, 하루 5권 초과 429",
        requestBody: json(ref("RegisterBookDto")),
        responses: {
          200: { description: "이미 등록된 책", ...json(ref("RegisteredBookDto")) },
          201: { description: "새로 등록", ...json(ref("RegisteredBookDto")) },
          400: { description: "입력값 오류" },
          401: { description: "로그인 필요" },
          429: { description: "하루 등록 한도 초과" },
        },
      },
    },
    "/api/mybooks": {
      get: { tags: ["MyBook"], responses: ok(arrayOf("MyBookDto")) },
      post: { tags: ["MyBook"], requestBody: json(ref("AddMyBookDto")), responses: ok(ref("MyBookDto")) },
    },
    "/api/mybooks/{bookId}": {
      delete: { tags: ["MyBook"], parameters: [bookIdPath], responses: { 204: { description: "No Content" } } },
    },
    "/api/mybooks/{bookId}/page": {
      patch: {
        tags: ["MyBook"],
        parameters: [bookIdPath],
        requestBody: json(ref("UpdatePageDto")),
        responses: ok(ref("MyBookDto")),
      },
    },
    "/api/mybooks/{bookId}/completion": {
      put: {
        tags: ["MyBook"],
        description: "전체 페이지 정보를 모르는 책의 완독 표시 또는 취소",
        parameters: [bookIdPath],
        requestBody: json({ type: "object", required: ["completed"], properties: { completed: { type: "boolean" } } }),
        responses: ok(ref("MyBookDto")),
      },
    },
    "/api/mybooks/{bookId}/status": {
      put: {
        tags: ["MyBook"],
        description: "전체 페이지 정보를 모르는 책의 독서 상태 변경",
        parameters: [bookIdPath],
        requestBody: json({ type: "object", required: ["status"], properties: {
          status: { type: "string", enum: ["NotStarted", "Reading", "Completed"] },
        } }),
        responses: ok(ref("MyBookDto")),
      },
    },
    "/api/likes": {
      get: { tags: ["Like"], description: "읽고 싶은 책 목록 (좋아요한 최신순)", responses: ok(arrayOf("LikedBookDto")) },
      post: {
        tags: ["Like"], description: "읽고 싶은 책 추가 (이미 좋아요했으면 그대로)",
        requestBody: json(ref("LikeBookDto")), responses: ok(ref("LikedBookDto")),
      },
    },
    "/api/likes/{bookId}": {
      delete: {
        tags: ["Like"], description: "좋아요 취소 (누르지 않았으면 그대로)",
        parameters: [bookIdPath], responses: { 204: { description: "No Content" } },
      },
    },
    "/api/Review": {
      post: { tags: ["Review"], requestBody: json(ref("CreateReviewDto")), responses: ok(ref("ReviewDto")) },
    },
    "/api/Review/{reviewId}": {
      patch: {
        tags: ["Review"], description: "한줄평 수정 (작성자만, 남의 한줄평은 403). 페이지를 바꾸면 작성과 같은 검증",
        parameters: [reactionPath[0]], requestBody: json(ref("UpdateReviewDto")), responses: ok(ref("ReviewDto")),
      },
      delete: {
        tags: ["Review"], description: "한줄평 삭제 (작성자만, 남의 한줄평은 403). 달린 반응도 함께 삭제",
        parameters: [reactionPath[0]], responses: { 204: { description: "No Content" } },
      },
    },
    "/api/Review/near": {
      get: {
        tags: ["Review"],
        parameters: [intQuery("BookId"), intQuery("CurrentPage"), intQuery("take", 5)],
        responses: ok(arrayOf("ReviewDto")),
      },
    },
    "/api/Review/closest": {
      get: { tags: ["Review"], parameters: [intQuery("BookId"), intQuery("CurrentPage")], responses: ok(ref("ReviewDto")) },
    },
    "/api/Review/spoilers": {
      get: {
        tags: ["Review"], description: "저장한 독서 진행도보다 뒤쪽의 한줄평 ID와 페이지 (최대 5개)",
        parameters: [intQuery("bookId")], responses: ok(arrayOf("SpoilerReviewPreviewDto")),
      },
    },
    "/api/Review/{reviewId}/reveal": {
      post: {
        tags: ["Review"], description: "사용자가 동의한 후 책장에 있는 책의 한줄평 열람",
        parameters: [reactionPath[0]], requestBody: json(ref("RevealReviewDto")), responses: ok(ref("ReviewDto")),
      },
    },
    "/api/Review/timeline": {
      get: { tags: ["Review"], parameters: [intQuery("BookId"), intQuery("CurrentPage")], responses: ok(arrayOf("ReviewDto")) },
    },
    "/api/Review/mine": {
      get: { tags: ["Review"], responses: ok(arrayOf("MyReviewDto")) },
    },
    "/api/taste/genres": {
      get: { tags: ["Taste"], description: "선호 장르 선택지 (등록된 책 기준)", responses: ok(arrayOf("GenreOptionDto")) },
    },
    "/api/taste/me": {
      get: { tags: ["Taste"], responses: ok(ref("TasteProfileDto")) },
    },
    "/api/taste/me/genres": {
      put: {
        tags: ["Taste"], description: "선호 장르 전체 교체 (최대 5개)",
        requestBody: json({ type: "object", properties: { genres: { type: "array", items: str } } }),
        responses: ok(ref("TasteProfileDto")),
      },
    },
    "/api/taste/recommendations": {
      get: { tags: ["Taste"], parameters: [intQuery("take", 10)], responses: ok(arrayOf("RecommendationDto")) },
    },
    "/api/Review/{reviewId}/reactions/{type}": {
      put: { tags: ["Review"], description: "반응 추가 (이미 눌렀으면 그대로)", parameters: reactionPath, responses: ok(ref("ReactionSummaryDto")) },
      delete: { tags: ["Review"], description: "반응 취소 (누르지 않았으면 그대로)", parameters: reactionPath, responses: ok(ref("ReactionSummaryDto")) },
    },
  },
  components: {
    schemas: {
      SignupDto: { type: "object", properties: { name: str, email: str, password: str, passwordConfirm: str } },
      LoginDto: { type: "object", properties: { email: str, password: str } },
      SendCodeDto: { type: "object", properties: { email: str } },
      VerifyCodeDto: { type: "object", properties: { email: str, code: str } },
      OAuthExchangeDto: { type: "object", properties: { code: str } },
      MessageResponse: { type: "object", properties: { message: str } },
      SendCodeResponse: { type: "object", properties: { message: str, expiresInSeconds: int } },
      UserDto: { type: "object", properties: { id: int, name: str, email: str, createdAt: date } },
      AuthResponse: { type: "object", properties: { user: ref("UserDto"), accessToken: str } },
      BookDto: { type: "object", properties: { id: int, title: str, author: str, totalPages: int, createdAt: date } },
      BookSearchResultDto: {
        type: "object",
        properties: { title: str, author: str, publisher: str, totalPages: int, isbn13: str, cover: str, category: str, genre: str },
      },
      RegisterBookDto: {
        type: "object",
        required: ["title", "author", "totalPages", "isbn13"],
        properties: {
          title: { type: "string", maxLength: 200 },
          author: { type: "string", maxLength: 100 },
          totalPages: { type: "integer", format: "int32", minimum: 1, maximum: 19999 },
          isbn13: { type: "string", description: "978/979로 시작하는 ISBN13 (하이픈 허용)" },
          publisher: { type: "string", nullable: true, maxLength: 100 },
          cover: { type: "string", nullable: true, description: "https 이미지 주소" },
          genre: { type: "string", nullable: true, description: "정해진 장르 목록 중 하나" },
        },
      },
      RegisteredBookDto: {
        type: "object",
        properties: {
          bookId: int, title: str, author: str, publisher: strNull, totalPages: int, isbn13: str,
          cover: strNull, genre: strNull, source: { type: "string", enum: ["manual", "external", "existing"] },
        },
      },
      AddMyBookDto: { type: "object", properties: { isbn13: str } },
      UpdatePageDto: { type: "object", properties: { currentPage: int } },
      MyBookDto: {
        type: "object",
        properties: {
          bookId: int, title: str, author: str, totalPages: int, cover: strNull,
          publisher: strNull, isbn13: strNull, currentPage: int, completedManually: { type: "boolean" },
          activeStatusOverride: { type: "string", nullable: true, enum: ["NotStarted", "Reading"] },
          status: { type: "string", enum: ["NotStarted", "Reading", "Completed"] }, addedAt: date,
        },
      },
      LikeBookDto: { type: "object", properties: { isbn13: str } },
      LikedBookDto: {
        type: "object",
        properties: {
          bookId: int, title: str, author: str, totalPages: int, cover: strNull,
          publisher: strNull, isbn13: strNull, likedAt: date, inShelf: { type: "boolean" },
        },
      },
      CreateReviewDto: { type: "object", properties: { bookId: int, page: int, content: str } },
      UpdateReviewDto: { type: "object", properties: { page: int, content: str } },
      SpoilerReviewPreviewDto: { type: "object", properties: { id: int, page: int } },
      RevealReviewDto: {
        type: "object", required: ["confirmed"],
        properties: { confirmed: { type: "boolean", enum: [true] } },
      },
      ReviewDto: {
        type: "object",
        properties: {
          id: int, bookId: int, writerId: int, writerName: str, page: int, content: str, createdAt: date,
          likeCount: int, empathyCount: int, myReactions: { type: "array", items: str },
        },
      },
      GenreOptionDto: { type: "object", properties: { genre: str, bookCount: int } },
      TasteProfileDto: {
        type: "object",
        properties: {
          preferredGenres: { type: "array", items: str },
          topGenres: { type: "array", items: { type: "object", properties: { genre: str, share: { type: "number" } } } },
          group: { type: "object", nullable: true, properties: { genre: str, memberCount: int } },
          similarReaderCount: int,
        },
      },
      RecommendationDto: {
        type: "object",
        properties: {
          bookId: int, title: str, author: str, publisher: strNull, cover: strNull, isbn13: str, totalPages: int,
          genre: strNull, score: { type: "number" }, reasons: { type: "array", items: str },
        },
      },
      ReactionSummaryDto: {
        type: "object",
        properties: { reviewId: int, likeCount: int, empathyCount: int, myReactions: { type: "array", items: str } },
      },
      MyReviewDto: {
        type: "object",
        properties: {
          id: int, bookId: int, bookTitle: str, cover: strNull, page: int, content: str, createdAt: date,
          likeCount: int, empathyCount: int,
        },
      },
    },
    // Swagger에 Bearer 인증 입력란 추가
    securitySchemes: {
      Bearer: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        in: "header",
        name: "Authorization",
        description: "JWT 토큰을 입력하세요. (Bearer 접두사 자동 추가됨)",
      },
    },
  },
  security: [{ Bearer: [] }],
};
