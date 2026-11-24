import { AppDbContext } from "../../Data/AppDbContext";
import { BadHttpRequestError, ForbiddenError } from "../../Common/Http/Errors";

export const AVERAGE_RATING_SQL = `ROUND(AVG("HalfStars") / 2, 1)::float8`;

export interface BookRating {
  averageRating: number | null;
  myRating: number | null;
}

export class BookRatingService {
  constructor(private readonly db: Pick<AppDbContext, "query">) {}

  async getByBookId(bookId: number, userId: number | null): Promise<BookRating> {
    const result = await this.db.query<BookRating>(
      `SELECT ${AVERAGE_RATING_SQL} AS "averageRating",
              MAX("HalfStars") FILTER (WHERE "UserId" = $2)::float8 / 2 AS "myRating"
       FROM "BookRatings" WHERE "BookId" = $1`,
      [bookId, userId],
    );
    return result.rows[0];
  }

  async getByIsbns(isbns: string[]): Promise<Record<string, number>> {
    if (!isbns.length) return {};
    const result = await this.db.query<{ isbn: string; averageRating: number }>(
      `SELECT b."Isbn13" AS isbn, ${AVERAGE_RATING_SQL} AS "averageRating"
       FROM "Books" b JOIN "BookRatings" r ON r."BookId" = b."Id"
       WHERE b."Isbn13" = ANY($1::text[]) GROUP BY b."Isbn13"`,
      [isbns],
    );
    return Object.fromEntries(result.rows.map(({ isbn, averageRating }) => [isbn, averageRating]));
  }

  async save(bookId: number, userId: number, halfStars: number): Promise<BookRating> {
    if (!Number.isInteger(halfStars) || halfStars < 1 || halfStars > 10)
      throw new BadHttpRequestError("별점은 0.5점부터 5점까지 선택할 수 있습니다.");

    const result = await this.db.query(
      `INSERT INTO "BookRatings" ("BookId", "UserId", "HalfStars")
       SELECT "BookId", "UserId", $3 FROM "UserBooks"
       WHERE "BookId" = $1 AND "UserId" = $2 AND "CurrentPage" > 0
       FOR UPDATE
       ON CONFLICT ("BookId", "UserId") DO UPDATE SET "HalfStars" = EXCLUDED."HalfStars"
       RETURNING "HalfStars"`,
      [bookId, userId, halfStars],
    );
    if (!result.rowCount) throw new ForbiddenError("책을 내 책장에 추가하고 읽은 페이지를 저장하면 별점을 남길 수 있어요.");
    return await this.getByBookId(bookId, userId);
  }

  async remove(bookId: number, userId: number): Promise<BookRating> {
    await this.db.query(
      `DELETE FROM "BookRatings" WHERE "BookId" = $1 AND "UserId" = $2`,
      [bookId, userId],
    );
    return await this.getByBookId(bookId, userId);
  }
}
