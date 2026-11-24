import { AppDbContext, BOOK_COLUMNS, REVIEW_COLUMNS, USER_BOOK_COLUMNS } from "../../Data/AppDbContext";
import { Book } from "../../Data/Entities/Book";
import { UserBook } from "../../Data/Entities/UserBook";
import { BadHttpRequestError, ForbiddenError, InvalidOperationError } from "../../Common/Http/Errors";
import { isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { CreateReviewDto } from "../Dtos/CreateReviewDto";
import { MyReviewDto } from "../Dtos/MyReviewDto";
import { ReactionSummaryDto, ReactionType } from "../Dtos/ReactionDto";
import { ReviewDto } from "../Dtos/ReviewDto";
import { ReviewCommentDto } from "../Dtos/ReviewCommentDto";
import { ReviewQueryDto } from "../Dtos/ReviewQueryDto";
import { UpdateReviewDto } from "../Dtos/UpdateReviewDto";
import { IReviewService } from "./IReviewService";

// 반응 종류 → 집계 컬럼 (SQL에 직접 들어가므로 이 표에 있는 값만 사용)
const COUNT_COLUMN: Record<ReactionType, string> = { like: "LikeCount", empathy: "EmpathyCount" };

// 조회한 사용자가 누른 반응 목록 ($userParam = 사용자 ID 파라미터 번호)
const myReactionsColumn = (userParam: number) => `
  COALESCE((SELECT array_agg(rr."Type" ORDER BY rr."Type") FROM "ReviewReactions" rr
            WHERE rr."ReviewId" = "Reviews"."Id" AND rr."UserId" = $${userParam}), '{}') AS "myReactions"`;

const MAX_REVIEW_LENGTH = 50;
const MAX_COMMENT_LENGTH = 500;
const completedShelfBook = `(ub."CompletedManually" OR (ub."ActiveStatusOverride" IS NULL AND b."TotalPages" > 0 AND ub."CurrentPage" >= b."TotalPages"))`;
const commentColumns = `c."Id" AS id, c."WriterId" AS "writerId", u."Name" AS "writerName",
  c."Content" AS content, c."CreatedAt" AS "createdAt"`;

const commentableReview = `
  FROM "Reviews" r
  JOIN "UserBooks" ub ON ub."BookId" = r."BookId" AND ub."UserId" = $1
  JOIN "Books" b ON b."Id" = ub."BookId"`;
const commentAccess = `r."Id" = $2 AND NOT r."IsPrivate" AND (
  $3::boolean OR r."Page" <= ub."CurrentPage" OR ${completedShelfBook}
)`;

function validateContent(content: string): string {
  if (isNullOrWhiteSpace(content))
    throw new BadHttpRequestError("한줄평 내용을 입력해주세요.");
  const trimmed = content.trim();
  if (Array.from(trimmed).length > MAX_REVIEW_LENGTH)
    throw new BadHttpRequestError(`한줄평은 ${MAX_REVIEW_LENGTH}자 이내로 입력해주세요.`);
  return trimmed;
}

export class ReviewService implements IReviewService {
  constructor(private readonly db: Pick<AppDbContext, "query">) {}

  // 한줄평 작성: 내용·페이지 검증 → 저장
  async createReview(userId: number, dto: CreateReviewDto): Promise<ReviewDto> {
    if (dto.isPrivate) throw new BadHttpRequestError("비공개 기록은 나만 보는 메모에 남겨주세요.");
    const content = validateContent(dto.content);
    await this.validatePage(userId, dto.bookId, dto.page);

    const review = (
      await this.db.query<Omit<ReviewDto, "myReactions">>(
        `INSERT INTO "Reviews" ("BookId", "WriterId", "Page", "Content", "CreatedAt")
         VALUES ($1, $2, $3, $4, $5)
         RETURNING ${REVIEW_COLUMNS}`,
        [dto.bookId, userId, dto.page, content, new Date()]
      )
    ).rows[0];

    return { ...review, myReactions: [] };
  }

  // 한줄평 수정: 작성자 확인 → 내용 검증 → 페이지를 바꿀 때만 작성과 같은 페이지 검증
  // (페이지를 그대로 두면 책장에서 책을 뺀 뒤에도 내용은 고칠 수 있음)
  async updateReview(userId: number, reviewId: number, dto: UpdateReviewDto): Promise<ReviewDto | null> {
    const review = await this.findOwnReview(userId, reviewId, "수정");
    if (!review) return null;
    if (dto.isPrivate !== undefined) throw new BadHttpRequestError("한줄평 공개 범위는 변경할 수 없어요.");

    const content = validateContent(dto.content);
    if (dto.page !== review.page)
      await this.validatePage(userId, review.bookId, dto.page);

    const updated = (
      await this.db.query<ReviewDto>(
        `UPDATE "Reviews" SET "Page" = $1, "Content" = $2
         WHERE "Id" = $3 AND "WriterId" = $4
         RETURNING ${REVIEW_COLUMNS}, ${myReactionsColumn(4)}`,
        [dto.page, content, reviewId, userId]
      )
    ).rows[0];
    return updated ?? null;
  }

  // 한줄평 삭제: 작성자 확인 → 삭제 (ReviewReactions는 FK CASCADE로 함께 삭제)
  async deleteReview(userId: number, reviewId: number): Promise<boolean> {
    const review = await this.findOwnReview(userId, reviewId, "삭제");
    if (!review) return false;

    const result = await this.db.query(
      `DELETE FROM "Reviews" WHERE "Id" = $1 AND "WriterId" = $2`,
      [reviewId, userId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  // 한줄평이 없으면 null, 남의 한줄평이면 403
  private async findOwnReview(
    userId: number,
    reviewId: number,
    action: string
  ): Promise<{ bookId: number; page: number } | null> {
    const review = (
      await this.db.query<{ writerId: number; bookId: number; page: number }>(
        `SELECT "WriterId" AS "writerId", "BookId" AS "bookId", "Page" AS page FROM "Reviews" WHERE "Id" = $1`,
        [reviewId]
      )
    ).rows[0];
    if (!review) return null;
    if (review.writerId !== userId)
      throw new ForbiddenError(`내가 쓴 한줄평만 ${action}할 수 있습니다.`);
    return review;
  }

  // 위시리스트 확인 → 1 이상 → 현재 페이지 이하(스포 방지) → 총 페이지 이하(알 때만)
  private async validatePage(userId: number, bookId: number, page: number): Promise<void> {
    if (page <= 0)
      throw new BadHttpRequestError("페이지는 1 이상이어야 합니다.");

    const userBook = (
      await this.db.query<UserBook>(
        `SELECT ${USER_BOOK_COLUMNS} FROM "UserBooks" WHERE "UserId" = $1 AND "BookId" = $2 LIMIT 1`,
        [userId, bookId]
      )
    ).rows[0];
    if (!userBook)
      throw new InvalidOperationError("위시리스트에 등록된 책에만 한줄평을 작성할 수 있습니다.");

    const book = (
      await this.db.query<Book>(`SELECT ${BOOK_COLUMNS} FROM "Books" WHERE "Id" = $1 LIMIT 1`, [bookId])
    ).rows[0];
    if (!book) throw new InvalidOperationError("Sequence contains no elements");

    if (page > userBook.currentPage)
      throw new BadHttpRequestError(
        `현재 페이지(${userBook.currentPage})보다 뒤의 페이지에는 작성할 수 없습니다. 먼저 진행도를 갱신해주세요.`
      );

    if (book.totalPages > 0 && page > book.totalPages)
      throw new BadHttpRequestError(`페이지는 총 페이지 수(${book.totalPages})를 넘을 수 없습니다.`);
  }

  // 현재 페이지 이하 + 가까운 페이지 순 N개 (스포 방지 핵심)
  async getNearbyReviews(userId: number, query: ReviewQueryDto, take: number): Promise<ReviewDto[]> {
    if (take <= 0) take = 5;

    return await this.queryBase(userId, query, take);
  }

  async getSpoilerPreviews(userId: number, bookId: number): Promise<Pick<ReviewDto, "id" | "page">[]> {
    const result = await this.db.query<Pick<ReviewDto, "id" | "page">>(
      `SELECT r."Id" AS id, r."Page" AS page
       FROM "Reviews" r
       JOIN "UserBooks" ub ON ub."BookId" = r."BookId" AND ub."UserId" = $1
       JOIN "Books" b ON b."Id" = ub."BookId"
       WHERE r."BookId" = $2 AND r."Page" > ub."CurrentPage"
         AND (NOT r."IsPrivate" OR r."WriterId" = $1)
         AND NOT ${completedShelfBook}
       ORDER BY r."Page", r."CreatedAt" DESC, r."Id" DESC`,
      [userId, bookId],
    );
    return result.rows;
  }

  async revealReview(userId: number, reviewId: number): Promise<ReviewDto | null> {
    const result = await this.db.query<ReviewDto>(
      `SELECT ${REVIEW_COLUMNS}, ${myReactionsColumn(1)} FROM "Reviews"
       WHERE "Id" = $2 AND (NOT "IsPrivate" OR "WriterId" = $1) AND EXISTS (
         SELECT 1 FROM "UserBooks" ub WHERE ub."BookId" = "Reviews"."BookId" AND ub."UserId" = $1
       )`,
      [userId, reviewId],
    );
    return result.rows[0] ?? null;
  }

  async getComments(userId: number, reviewId: number, reveal: boolean): Promise<ReviewCommentDto[] | null> {
    const result = await this.db.query<ReviewCommentDto>(
      `SELECT ${commentColumns} ${commentableReview}
       LEFT JOIN "ReviewComments" c ON c."ReviewId" = r."Id"
       LEFT JOIN "Users" u ON u."Id" = c."WriterId"
       WHERE ${commentAccess} ORDER BY c."Id"`,
      [userId, reviewId, reveal],
    );
    return result.rows.length ? result.rows.filter(comment => comment.id !== null) : null;
  }

  async addComment(userId: number, reviewId: number, content: string, reveal: boolean): Promise<ReviewCommentDto | null> {
    const trimmed = content.trim();
    if (!trimmed || Array.from(trimmed).length > MAX_COMMENT_LENGTH)
      throw new BadHttpRequestError(`댓글은 1자 이상 ${MAX_COMMENT_LENGTH}자 이내로 입력해주세요.`);

    const result = await this.db.query<ReviewCommentDto>(
      `WITH added AS (
         INSERT INTO "ReviewComments" ("ReviewId", "WriterId", "Content")
         SELECT r."Id", $1, $4 ${commentableReview} WHERE ${commentAccess}
         RETURNING *
       )
       SELECT ${commentColumns} FROM added c JOIN "Users" u ON u."Id" = c."WriterId"`,
      [userId, reviewId, reveal, trimmed],
    );
    return result.rows[0] ?? null;
  }

  async deleteComment(userId: number, reviewId: number, commentId: number): Promise<boolean> {
    const result = await this.db.query(
      `DELETE FROM "ReviewComments" WHERE "Id" = $1 AND "ReviewId" = $2 AND "WriterId" = $3`,
      [commentId, reviewId, userId],
    );
    return (result.rowCount ?? 0) > 0;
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
              r."LikeCount" AS "likeCount", r."EmpathyCount" AS "empathyCount", r."IsPrivate" AS "isPrivate"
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
      await this.db.query<{ writerId: number }>(`SELECT "WriterId" AS "writerId" FROM "Reviews" WHERE "Id" = $1 AND NOT "IsPrivate"`, [reviewId])
    ).rows[0];
    if (!review) return null;
    if (review.writerId === userId)
      throw new BadHttpRequestError("내가 쓴 한줄평에는 반응할 수 없습니다.");

    // 반응 저장과 카운트 갱신을 한 문장으로 처리 (동시 요청에도 카운트가 어긋나지 않음)
    const column = COUNT_COLUMN[type];
    const result = await this.db.query<{ likeCount: number; empathyCount: number }>(
      `WITH target AS (
         SELECT "Id" FROM "Reviews" WHERE "Id" = $1 AND NOT "IsPrivate" FOR UPDATE
       ), inserted AS (
         INSERT INTO "ReviewReactions" ("ReviewId", "UserId", "Type", "CreatedAt")
         SELECT "Id", $2, $3, $4 FROM target
         ON CONFLICT ("ReviewId", "UserId", "Type") DO NOTHING
         RETURNING 1
       )
       UPDATE "Reviews" SET "${column}" = "${column}" + (SELECT COUNT(*) FROM inserted)::int
       WHERE "Id" IN (SELECT "Id" FROM target)
       RETURNING "LikeCount" AS "likeCount", "EmpathyCount" AS "empathyCount"`,
      [reviewId, userId, type, new Date()]
    );
    return await this.toSummary(userId, reviewId, result.rows[0]);
  }

  // 반응 취소: 누르지 않은 반응이면 그대로
  async removeReaction(userId: number, reviewId: number, type: ReactionType): Promise<ReactionSummaryDto | null> {
    const column = COUNT_COLUMN[type];
    const result = await this.db.query<{ likeCount: number; empathyCount: number }>(
      `WITH target AS (
         SELECT "Id" FROM "Reviews" WHERE "Id" = $1 AND NOT "IsPrivate" FOR UPDATE
       ), deleted AS (
         DELETE FROM "ReviewReactions"
         WHERE "ReviewId" IN (SELECT "Id" FROM target) AND "UserId" = $2 AND "Type" = $3
         RETURNING 1
       )
       UPDATE "Reviews" SET "${column}" = "${column}" - (SELECT COUNT(*) FROM deleted)::int
       WHERE "Id" IN (SELECT "Id" FROM target)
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
    let sql = `WITH progress AS (
                 SELECT ub."CurrentPage" AS page, ${completedShelfBook} AS completed
                 FROM "UserBooks" ub JOIN "Books" b ON b."Id" = ub."BookId"
                 WHERE ub."UserId" = $3 AND ub."BookId" = $1
               )
               SELECT ${REVIEW_COLUMNS}, ${myReactionsColumn(3)} FROM "Reviews" CROSS JOIN progress
               WHERE "BookId" = $1 AND (NOT "IsPrivate" OR "WriterId" = $3)
                 AND (progress.completed OR "Page" <= LEAST($2, progress.page))
               ORDER BY "Page" DESC, "CreatedAt" DESC, "Id" DESC`;
    if (take !== undefined) {
      params.push(take);
      sql += ` LIMIT $4`;
    }
    const result = await this.db.query<ReviewDto>(sql, params);
    return result.rows;
  }
}
