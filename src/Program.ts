import path from "path";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import swaggerUi from "swagger-ui-express";
import { configuration } from "./Common/Configuration";
import { createAuthentication } from "./Common/Http/Authentication";
import { ModelBindingError, sendProblem } from "./Common/Http/ModelBinding";
import { createDbContext, migrate } from "./Data/AppDbContext";
import { AuthService } from "./auth/Services/AuthService";
import { GoogleOAuthService } from "./auth/Services/GoogleOAuthService";
import { OAuthStateStore } from "./auth/Services/OAuthStateStore";
import { OAuthController } from "./auth/Controllers/OAuthController";
import { BookService } from "./books/Services/BookService";
import { BookRatingService } from "./books/Services/BookRatingService";
import { BookRatingController } from "./books/Controllers/BookRatingController";
import { PrivateBookMemoController } from "./books/Controllers/PrivateBookMemoController";
import { PrivateBookMemoService } from "./books/Services/PrivateBookMemoService";
import { MyBookService } from "./books/Services/MyBookService";
import { LibraryController } from "./books/Controllers/LibraryController";
import { GenreBrowseService } from "./books/Services/GenreBrowseService";
import { MonthlyBookService } from "./monthly/Services/MonthlyBookService";
import { MonthlyBookController } from "./monthly/Controllers/MonthlyBookController";
import { BestBookController } from "./monthly/Controllers/BestBookController";
import { BestBookService } from "./monthly/Services/BestBookService";
import { BookRegistrationService } from "./books/Services/BookRegistrationService";
import { BookRegistrationController } from "./books/Controllers/BookRegistrationController";
import { MyBookController } from "./books/Controllers/MyBookController";
import { ReviewService } from "./reviews/Services/ReviewService";
import { ReviewController } from "./reviews/Controllers/ReviewController";
import { TasteController } from "./taste/Controllers/TasteController";
import { LikeService } from "./likes/Services/LikeService";
import { LikeController } from "./likes/Controllers/LikeController";
import { TasteService } from "./taste/Services/TasteService";
import { swaggerDocument } from "./Swagger";

import { ReviewSubmissionController } from "./reviews/Controllers/ReviewSubmissionController";

async function main() {
  // 1. DB 연결 (PostgreSQL)
  const connectionString = configuration.getConnectionString("DefaultConnection");
  if (!connectionString) throw new Error("ConnectionStrings__DefaultConnection 환경변수가 설정되지 않았습니다.");
  const db = createDbContext(connectionString);

  // 2. 서비스 등록 (의존성 주입)
  const authService = new AuthService(db, configuration);
  const googleOAuthService = new GoogleOAuthService(configuration);
  const oauthStateStore = new OAuthStateStore();
  const bookService = new BookService(db, configuration);
  const myBookService = new MyBookService(db, bookService);
  const bookRegistrationService = new BookRegistrationService(db, bookService);
  const reviewService = new ReviewService(db);
  const monthlyBookService = new MonthlyBookService(db, configuration);
  const genreBrowseService = new GenreBrowseService(configuration);
  const tasteService = new TasteService(db, monthlyBookService, genreBrowseService);
  const likeService = new LikeService(db, bookService);

  // 3. JWT 인증
  const jwtKey = configuration.get("Jwt:Key");
  if (!jwtKey) throw new Error("Jwt__Key 환경변수가 설정되지 않았습니다.");
  const { authenticate, authorize } = createAuthentication(jwtKey);

  const app = express();
  app.disable("x-powered-by");

  // 기존 기본 동작 유지. 검증/운영에서 스키마 변경 없이 시작할 때만 명시적으로 건너뜀.
  if (process.env.SKIP_DB_MIGRATIONS !== "true") await migrate(db);

  app.use(cors());

  // UseDefaultFiles + UseStaticFiles
  app.use(express.static(path.resolve(process.cwd(), "wwwroot")));

  // 4. Swagger
  app.get("/swagger/v1/swagger.json", (_req, res) => res.json(swaggerDocument));
  app.use("/swagger", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

  app.use("/api/memos", express.json({ strict: false, limit: "1mb" }));
  app.use(express.json({ strict: false }));
  app.use(authenticate);

  app.use("/api/auth/oauth", OAuthController(authService, googleOAuthService, oauthStateStore));
  app.use("/api/library/books", BookRegistrationController(bookRegistrationService, authorize));
  app.use("/api/library", LibraryController(bookService, genreBrowseService));
  app.use("/api/monthly", MonthlyBookController(monthlyBookService));
  app.use("/api/best", BestBookController(new BestBookService(monthlyBookService, genreBrowseService)));
  app.use("/api/mybooks", MyBookController(myBookService, authorize));
  app.use("/api/ratings", BookRatingController(new BookRatingService(db), authorize));
  app.use("/api/memos", PrivateBookMemoController(new PrivateBookMemoService(db), authorize));
  app.use("/api/likes", LikeController(likeService, authorize));
  app.use("/api/review-submissions", ReviewSubmissionController(db, authorize));
  app.use("/api/review", ReviewController(reviewService, authorize));
  app.use("/api/taste", TasteController(tasteService, authorize));

  // 잘못된 JSON 본문 → ProblemDetails
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === "object" && (err as { type?: string }).type === "entity.parse.failed") {
      return sendProblem(res, new ModelBindingError({ $: ["The JSON value could not be converted."] }));
    }
    next(err);
  });

  const port = Number(process.env.PORT ?? 8080);
  app.listen(port, () => {
    console.log(`Now listening on: http://localhost:${port}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
