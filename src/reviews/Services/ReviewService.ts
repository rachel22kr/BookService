import { AppDbContext, BOOK_COLUMNS, REVIEW_COLUMNS, USER_BOOK_COLUMNS } from "../../Data/AppDbContext";
import { Book } from "../../Data/Entities/Book";
import { UserBook } from "../../Data/Entities/UserBook";
import { BadHttpRequestError, InvalidOperationError } from "../../Common/Http/Errors";
import { isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { CreateReviewDto } from "../Dtos/CreateReviewDto";
import { MyReviewDto } from "../Dtos/MyReviewDto";
import { ReactionSummaryDto, ReactionType } from "../Dtos/ReactionDto";
import { ReviewDto } from "../Dtos/ReviewDto";
import { ReviewQueryDto } from "../Dtos/ReviewQueryDto";
import { IReviewService } from "./IReviewService";

// 반응 종류 → 집계 컬럼 (SQL에 직접 들어가므로 이 표에 있는 값만 사용)
const COUNT_COLUMN: Record<ReactionType, string> = { like: "LikeCount", empathy: "EmpathyCount" };

// 조회한 사용자가 누른 반응 목록 ($userParam = 사용자 ID 파라미터 번호)
const myReactionsColumn = (userParam: number) => `
  COALESCE((SELECT array_agg(rr."Type" ORDER BY rr."Type") FROM "ReviewReactions" rr
            WHERE rr."ReviewId" = "Reviews"."Id" AND rr."UserId" = $${userParam}), '{}') AS "myReactions"`;

export class ReviewService implements IReviewService {
  constructor(private readonly db: AppDbContext) {}

  // 한줄평 작성: 위시리스트 확인 → 페이지 검증 → 저장 → CurrentPage 자동 max 갱신
  async createReview(userId: number, dto: CreateReviewDto): Promise<ReviewDto> {
    if (isNullOrWhiteSpace(dto.content))
      throw new BadHttpRequestError("한줄평 내용을 입력해주세요.");

    if (dto.page <= 0)
      throw new BadHttpRequestError("페이지는 1 이상이어야 합니다.");

    const userBook = (
      await this.db.query<UserBook>(
        `SELECT ${USER_BOOK_COLUMNS} FROM "UserBooks" WHERE "UserId" = $1 AND "BookId" = $2 LIMIT 1`,
        [userId, dto.bookId]
      )
    ).rows[0];
    if (!userBook)
      throw new InvalidOperationError("위시리스트에 등록된 책에만 한줄평을 작성할 수 있습니다.");

    const book = (
      await this.db.query<Book>(`SELECT ${BOOK_COLUMNS} FROM "Books" WHERE "Id" = $1 LIMIT 1`, [dto.bookId])
    ).rows[0];
    if (!book) throw new InvalidOperationError("Sequence contains no elements");

    // 스포 방지: 현재 진행한 페이지 이하만 작성 가능
    if (dto.page > userBook.currentPage)
      throw new BadHttpRequestError(
        `현재 페이지(${userBook.currentPage})보다 뒤의 페이지에는 작성할 수 없습니다. 먼저 진행도를 갱신해주세요.`
      );

    // TotalPages 알면 상한 검증, 모르면(0) 통과
    if (book.totalPages > 0 && dto.page > book.totalPages)
      throw new BadHttpRequestError(`페이지는 총 페이지 수(${book.totalPages})를 넘을 수 없습니다.`);

    const review = (
      await this.db.query<Omit<ReviewDto, "myReactions">>(
        `INSERT INTO "Reviews" ("BookId", "WriterId", "Page", "Content", "CreatedAt")
         VALUES ($1, $2, $3, $4, $5)
         RETURNING ${REVIEW_COLUMNS}`,
        [dto.bookId, userId, dto.page, dto.content.trim(), new Date()]
      )
    ).rows[0];

    return { ...review, myReactions: [] };
  }

  // 현재 페이지 이하 + 가까운 페이지 순 N개 (스포 방지 핵심)
  async getNearbyReviews(userId: number, query: ReviewQueryDto, take: number): Promise<ReviewDto[]> {
    if (take <= 0) take = 5;

    return await this.queryBase(userId, query, take);
  }

  async getClosestReview(userId: number, query: ReviewQueryDto): Promise<ReviewDto | null> {
    const rows = await this.queryBase(userId, query, 1);
    return rows[0] ?? null;
  }

  async getTimeline(userId: number, query: ReviewQueryDto): Promise<ReviewDto[]> {
    return await this.queryBase(userId, query);
  }

  async getMyReviews(userId: number): Promise<MyReviewDto[]> {
    const result = await this.db.query<MyReviewDto>(
      `SELECT r."Id" AS id, b."Id" AS "bookId", b."Title" AS "bookTitle", b."Cover" AS cover,
              r."Page" AS page, r."Content" AS content, r."CreatedAt" AS "createdAt",
              r."LikeCount" AS "likeCount", r."EmpathyCount" AS "empathyCount"
       FROM "Reviews" r
       INNER JOIN "Books" b ON r."BookId" = b."Id"
       WHERE r."WriterId" = $1
       ORDER BY r."CreatedAt" DESC`,
      [userId]
    );
    return result.rows;
  }

  // 반응 추가: 이미 누른 반응이면 그대로 (카운트는 실제로 추가된 경우에만 +1)
  async addReaction(userId: number, reviewId: number, type: ReactionType): Promise<ReactionSummaryDto | null> {
    const review = (
      await this.db.query<{ writerId: number }>(`SELECT "WriterId" AS "writerId" FROM "Reviews" WHERE "Id" = $1`, [reviewId])
    ).rows[0];
    if (!review) return null;
    if (review.writerId === userId)
      throw new BadHttpRequestError("내가 쓴 한줄평에는 반응할 수 없습니다.");

    // 반응 저장과 카운트 갱신을 한 문장으로 처리 (동시 요청에도 카운트가 어긋나지 않음)
    const column = COUNT_COLUMN[type];
    const result = await this.db.query<{ likeCount: number; empathyCount: number }>(
      `WITH inserted AS (
         INSERT INTO "ReviewReactions" ("ReviewId", "UserId", "Type", "CreatedAt")
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ("ReviewId", "UserId", "Type") DO NOTHING
         RETURNING 1
       )
       UPDATE "Reviews" SET "${column}" = "${column}" + (SELECT COUNT(*) FROM inserted)::int
       WHERE "Id" = $1
       RETURNING "LikeCount" AS "likeCount", "EmpathyCount" AS "empathyCount"`,
      [reviewId, userId, type, new Date()]
    );
    return await this.toSummary(userId, reviewId, result.rows[0]);
  }

  // 반응 취소: 누르지 않은 반응이면 그대로
  async removeReaction(userId: number, reviewId: number, type: ReactionType): Promise<ReactionSummaryDto | null> {
    const column = COUNT_COLUMN[type];
    const result = await this.db.query<{ likeCount: number; empathyCount: number }>(
      `WITH deleted AS (
         DELETE FROM "ReviewReactions"
         WHERE "ReviewId" = $1 AND "UserId" = $2 AND "Type" = $3
         RETURNING 1
       )
       UPDATE "Reviews" SET "${column}" = "${column}" - (SELECT COUNT(*) FROM deleted)::int
       WHERE "Id" = $1
       RETURNING "LikeCount" AS "likeCount", "EmpathyCount" AS "empathyCount"`,
      [reviewId, userId, type]
    );
    return await this.toSummary(userId, reviewId, result.rows[0]);
  }

  private async toSummary(
    userId: number,
    reviewId: number,
    counts: { likeCount: number; empathyCount: number } | undefined
  ): Promise<ReactionSummaryDto | null> {
    if (!counts) return null;
    const mine = await this.db.query<{ type: ReactionType }>(
      `SELECT "Type" AS type FROM "ReviewReactions" WHERE "ReviewId" = $1 AND "UserId" = $2 ORDER BY "Type"`,
      [reviewId, userId]
    );
    return { reviewId, ...counts, myReactions: mine.rows.map((r) => r.type) };
  }

  // 같은 책 & 현재 페이지 이하 → 페이지 가까운 순 → 최신순
  private async queryBase(userId: number, query: ReviewQueryDto, take?: number): Promise<ReviewDto[]> {
    const params: unknown[] = [query.bookId, query.currentPage, userId];
    let sql = `SELECT ${REVIEW_COLUMNS}, ${myReactionsColumn(3)} FROM "Reviews"
               WHERE "BookId" = $1 AND "Page" <= $2
               ORDER BY "Page" DESC, "CreatedAt" DESC`;
    if (take !== undefined) {
      params.push(take);
      sql += ` LIMIT $4`;
    }
    const result = await this.db.query<ReviewDto>(sql, params);
    return result.rows;
  }
}
