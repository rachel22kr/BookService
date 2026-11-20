import { AppDbContext } from "../../Data/AppDbContext";
import { BadHttpRequestError } from "../../Common/Http/Errors";
import { BOOK_GENRES } from "../../books/Genre";
import { AVERAGE_RATING_SQL } from "../../books/Services/BookRatingService";
import {
  GenreOptionDto, MAX_GENRE_LENGTH, MAX_PREFERRED_GENRES, RecommendationDto, TasteProfileDto,
} from "../Dtos/TasteDto";
import {
  buildVectors, GenreSignal, rankGenres, similarReaders, TASTE_WEIGHTS, topGenre,
} from "./TasteAlgorithm";

// 사용자별 장르 가중치 (TASTE_WEIGHTS 숫자 상수만 SQL에 넣음)
const GENRE_SIGNALS_SQL = `
  SELECT "UserId" AS "userId", genre, SUM(w)::float8 AS weight FROM (
    SELECT "UserId", "Genre" AS genre, ${TASTE_WEIGHTS.preferredGenre}::float8 AS w
    FROM "UserPreferredGenres"
    UNION ALL
    SELECT ub."UserId", b."Genre",
           ${TASTE_WEIGHTS.shelfBook} + CASE WHEN b."TotalPages" > 0
             THEN ${TASTE_WEIGHTS.shelfProgressMax} * LEAST(ub."CurrentPage"::float8 / b."TotalPages", 1) ELSE 0 END
    FROM "UserBooks" ub JOIN "Books" b ON b."Id" = ub."BookId"
    WHERE b."Genre" IS NOT NULL
    UNION ALL
    SELECT r."WriterId", b."Genre", ${TASTE_WEIGHTS.review}
    FROM "Reviews" r JOIN "Books" b ON b."Id" = r."BookId"
    WHERE b."Genre" IS NOT NULL AND NOT r."IsPrivate"
    UNION ALL
    SELECT rr."UserId", b."Genre", ${TASTE_WEIGHTS.reaction}
    FROM "ReviewReactions" rr
    JOIN "Reviews" r ON r."Id" = rr."ReviewId"
    JOIN "Books" b ON b."Id" = r."BookId"
    WHERE b."Genre" IS NOT NULL AND NOT r."IsPrivate"
  ) s
  GROUP BY "UserId", genre`;

type RecommendationCandidate = Omit<RecommendationDto, "score" | "reasons"> & { likeCount: number };

const popularityOf = (book: RecommendationCandidate) => book.shelfCount + book.likeCount;

export class TasteService {
  constructor(private readonly db: AppDbContext) {}

  async getGenreOptions(): Promise<GenreOptionDto[]> {
    const result = await this.db.query<GenreOptionDto>(
      `SELECT "Genre" AS genre, COUNT(*)::int AS "bookCount" FROM "Books"
       WHERE "Genre" IS NOT NULL
       GROUP BY "Genre"`
    );
    const counts = new Map(result.rows.map(({ genre, bookCount }) => [genre, bookCount]));
    return BOOK_GENRES.map(genre => ({ genre, bookCount: counts.get(genre) ?? 0 }));
  }

  async getProfile(userId: number): Promise<TasteProfileDto> {
    const [preferences, vectors] = await Promise.all([this.loadPreferredGenres(), this.loadVectors()]);
    const preferred = preferences.get(userId) ?? [];

    // The profile summarizes saved choices, with reading activity informing their weights.
    const profileVectors = new Map(vectors);
    for (const [id, genres] of preferences) {
      const activity = vectors.get(id);
      profileVectors.set(id, new Map(genres.map(genre => [
        genre, activity?.get(genre) ?? TASTE_WEIGHTS.preferredGenre,
      ])));
    }

    const ranked = rankGenres(profileVectors.get(userId));
    const total = ranked.reduce((sum, g) => sum + g.weight, 0);
    const myTop = ranked[0]?.genre ?? null;

    let memberCount = 0;
    if (myTop) for (const vec of profileVectors.values()) if (topGenre(vec) === myTop) memberCount++;

    return {
      preferredGenres: preferred,
      topGenres: ranked.slice(0, 5).map((g) => ({ genre: g.genre, share: Math.round((g.weight / total) * 100) / 100 })),
      group: myTop ? { genre: myTop, memberCount } : null,
      similarReaderCount: similarReaders(userId, vectors).length,
    };
  }

  // 선호 장르 전체 교체 (빈 배열이면 모두 해제)
  async setPreferredGenres(userId: number, genres: unknown): Promise<TasteProfileDto> {
    if (!Array.isArray(genres) || genres.some((g) => typeof g !== "string"))
      throw new BadHttpRequestError("genres는 문자열 배열이어야 합니다.");

    const cleaned = [...new Set((genres as string[]).map((g) => g.trim()).filter(Boolean))];
    if (cleaned.length > MAX_PREFERRED_GENRES)
      throw new BadHttpRequestError(`선호 장르는 최대 ${MAX_PREFERRED_GENRES}개까지 고를 수 있습니다.`);
    if (cleaned.some((g) => g.length > MAX_GENRE_LENGTH))
      throw new BadHttpRequestError(`장르 이름은 ${MAX_GENRE_LENGTH}자 이하여야 합니다.`);

    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      await client.query(`DELETE FROM "UserPreferredGenres" WHERE "UserId" = $1`, [userId]);
      if (cleaned.length > 0)
        await client.query(
          `INSERT INTO "UserPreferredGenres" ("UserId", "Genre", "CreatedAt")
           SELECT $1, g, $3 FROM unnest($2::text[]) AS g`,
          [userId, cleaned, new Date()]
        );
      await client.query("COMMIT");
    } catch (ex) {
      await client.query("ROLLBACK");
      throw ex;
    } finally {
      client.release();
    }

    return await this.getProfile(userId);
  }

  async getRecommendations(userId: number, take: number): Promise<RecommendationDto[]> {
    if (take <= 0) take = 10;
    take = Math.min(take, 50);

    const [preferences, books] = await Promise.all([
      this.db.query<{ genre: string }>(
        `SELECT "Genre" AS genre FROM "UserPreferredGenres" WHERE "UserId" = $1`, [userId],
      ).then(result => new Set(result.rows.map(row => row.genre))),
      // 책장에 바로 추가할 수 있도록 ISBN13이 있는 책만 후보
      this.db.query<RecommendationCandidate>(
        `SELECT b."Id" AS "bookId", b."Title" AS title, b."Author" AS author, b."Publisher" AS publisher, b."Cover" AS cover,
                b."Isbn13" AS isbn13, b."TotalPages" AS "totalPages", b."Genre" AS genre,
                COALESCE(shelf.count, 0)::int AS "shelfCount",
                COALESCE(likes.count, 0)::int AS "likeCount",
                COALESCE(reactions.count, 0)::int AS "reactionCount", ratings.average AS "averageRating"
         FROM "Books" b
         LEFT JOIN (
           SELECT "BookId", COUNT(DISTINCT "UserId") AS count FROM "UserBooks" GROUP BY "BookId"
         ) shelf ON shelf."BookId" = b."Id"
         LEFT JOIN (
           SELECT "BookId", COUNT(*) AS count FROM "BookLikes" GROUP BY "BookId"
         ) likes ON likes."BookId" = b."Id"
         LEFT JOIN (
           SELECT "BookId", SUM("LikeCount") + SUM("EmpathyCount") AS count
           FROM "Reviews" WHERE NOT "IsPrivate" GROUP BY "BookId"
         ) reactions ON reactions."BookId" = b."Id"
         LEFT JOIN (
           SELECT "BookId", ${AVERAGE_RATING_SQL} AS average FROM "BookRatings" GROUP BY "BookId"
         ) ratings ON ratings."BookId" = b."Id"
         WHERE b."Isbn13" IS NOT NULL AND b."Isbn13" <> ''
           AND NOT EXISTS (SELECT 1 FROM "UserBooks" ub WHERE ub."UserId" = $1 AND ub."BookId" = b."Id")
           AND NOT EXISTS (SELECT 1 FROM "Reviews" r WHERE r."WriterId" = $1 AND r."BookId" = b."Id")`,
        [userId],
      ).then((r) => r.rows),
    ]);

    const matches = books.filter(book => book.genre !== null && preferences.has(book.genre));
    const ranked = (matches.length ? matches : books).sort((a, b) =>
      popularityOf(b) - popularityOf(a) || b.shelfCount - a.shelfCount || b.bookId - a.bookId);
    const highestPopularity = ranked.length ? popularityOf(ranked[0]) : 0;

    return ranked.slice(0, take).map(candidate => {
      const { likeCount, ...book } = candidate;
      const reasons: string[] = [];
      if (matches.length) reasons.push(`선호 장르 '${book.genre}'`);
      if (book.shelfCount > 0) reasons.push(`독자 ${book.shelfCount}명이 내 책장에 담은 책`);
      if (likeCount > 0) reasons.push(`독자 ${likeCount}명이 좋아요를 누른 책`);
      return {
        ...book,
        score: highestPopularity ? Math.round(popularityOf(candidate) / highestPopularity * 1000) / 1000 : 0,
        reasons,
      };
    });
  }

  private async loadPreferredGenres(): Promise<Map<number, string[]>> {
    const { rows } = await this.db.query<{ userId: number; genre: string }>(
      `SELECT "UserId" AS "userId", "Genre" AS genre FROM "UserPreferredGenres"
       ORDER BY "UserId", "CreatedAt", "Id"`
    );
    const preferences = new Map<number, string[]>();
    for (const { userId, genre } of rows) {
      const genres = preferences.get(userId) ?? [];
      genres.push(genre);
      preferences.set(userId, genres);
    }
    return preferences;
  }

  private async loadVectors() {
    const result = await this.db.query<GenreSignal>(GENRE_SIGNALS_SQL);
    return buildVectors(result.rows);
  }
}
