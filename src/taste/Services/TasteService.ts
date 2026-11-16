import { AppDbContext } from "../../Data/AppDbContext";
import { BadHttpRequestError } from "../../Common/Http/Errors";
import { BOOK_GENRES } from "../../books/Genre";
import {
  GenreOptionDto, MAX_GENRE_LENGTH, MAX_PREFERRED_GENRES, RecommendationDto, TasteProfileDto,
} from "../Dtos/TasteDto";
import {
  buildVectors, CandidateBook, GenreSignal, ReadRecord, rankGenres, recommend, similarReaders, TASTE_WEIGHTS, topGenre,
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
    WHERE b."Genre" IS NOT NULL
    UNION ALL
    SELECT rr."UserId", b."Genre", ${TASTE_WEIGHTS.reaction}
    FROM "ReviewReactions" rr
    JOIN "Reviews" r ON r."Id" = rr."ReviewId"
    JOIN "Books" b ON b."Id" = r."BookId"
    WHERE b."Genre" IS NOT NULL
  ) s
  GROUP BY "UserId", genre`;

// 누가 어떤 책을 읽었는지 (책장에 있거나 한줄평을 쓴 책)
const READ_RECORDS_SQL = `
  SELECT "UserId" AS "userId", "BookId" AS "bookId" FROM "UserBooks"
  UNION
  SELECT "WriterId", "BookId" FROM "Reviews"`;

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

    // The profile summarizes saved choices. Recommendation scores still use all reading activity.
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

    const [vectors, records, books] = await Promise.all([
      this.loadVectors(),
      this.db.query<ReadRecord>(READ_RECORDS_SQL).then((r) => r.rows),
      // 책장에 바로 추가할 수 있도록 ISBN13이 있는 책만 후보
      this.db.query<CandidateBook & Omit<RecommendationDto, "bookId" | "score" | "reasons">>(
        `SELECT "Id" AS id, "Title" AS title, "Author" AS author, "Publisher" AS publisher, "Cover" AS cover,
                "Isbn13" AS isbn13, "TotalPages" AS "totalPages", "Genre" AS genre
         FROM "Books" WHERE "Isbn13" IS NOT NULL AND "Isbn13" <> ''`
      ).then((r) => r.rows),
    ]);

    const byId = new Map(books.map((b) => [b.id, b]));
    return recommend(userId, vectors, records, books, take).map((s) => {
      const { id: _id, ...book } = byId.get(s.bookId)!;
      return { bookId: s.bookId, ...book, score: s.score, reasons: s.reasons };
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
