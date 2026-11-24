import { AppDbContext } from "../../Data/AppDbContext";
import { BadHttpRequestError, InvalidOperationError } from "../../Common/Http/Errors";
import { BOOK_GENRES } from "../../books/Genre";
import { AVERAGE_RATING_SQL } from "../../books/Services/BookRatingService";
import { GenreBrowseService } from "../../books/Services/GenreBrowseService";
import { MonthlyBookService } from "../../monthly/Services/MonthlyBookService";
import {
  GenreOptionDto, MAX_GENRE_LENGTH, MAX_PREFERRED_GENRES, RecommendationDto, RecommendationSort, TasteProfileDto,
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

type RecommendationCandidate = Omit<RecommendationDto, "score" | "reasons">;

const popularityOf = (book: RecommendationCandidate) => book.shelfCount + book.likeCount;

export class TasteService {
  constructor(
    private readonly db: AppDbContext,
    private readonly monthlyBooks: Pick<MonthlyBookService, "getLatest">,
    private readonly genreBooks: Pick<GenreBrowseService, "popularForGenres">,
  ) {}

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

  async getRecommendations(userId: number, take: number, sort: RecommendationSort = "popular", genre = ""): Promise<RecommendationDto[]> {
    const { rows: preferences } = await this.db.query<{ genre: string }>(
      `SELECT "Genre" AS genre FROM "UserPreferredGenres" WHERE "UserId" = $1`, [userId],
    );
    const genres = genre ? [genre] : preferences.map(preference => preference.genre);
    const statSort = sort === "shelfCount" || sort === "likeCount" ? sort : null;
    const monthly = !genres.length && !statSort ? (await this.monthlyBooks.getLatest()).books.slice(0, 50) : null;
    const genrePopularity = genres.length > 0 && sort === "popular";
    const lending = genrePopularity ? await this.genreBooks.popularForGenres(genres).catch(error => {
      console.warn("[추천 도서] 장르별 인기 도서를 불러오지 못했습니다.", error instanceof Error ? error.name : "");
      return null;
    }) : [];
    const lendingIsbns = new Set(lending?.map(book => book.isbn13));
    const sourceIsbns = monthly?.map(book => book.isbn13) ?? (lendingIsbns.size ? [...lendingIsbns] : null);

    const { rows: books } = await this.db.query<RecommendationCandidate & { excluded: boolean }>(
      `SELECT b."Id" AS "bookId", b."Title" AS title, b."Author" AS author, b."Publisher" AS publisher, b."Cover" AS cover,
                b."Isbn13" AS isbn13, b."TotalPages" AS "totalPages", b."Genre" AS genre,
                COALESCE(shelf.count, 0)::int AS "shelfCount",
                COALESCE(likes.count, 0)::int AS "likeCount",
                COALESCE(reactions.count, 0)::int AS "reactionCount", ratings.average AS "averageRating",
                (EXISTS (SELECT 1 FROM "UserBooks" ub WHERE ub."UserId" = $1 AND ub."BookId" = b."Id")
                 OR EXISTS (SELECT 1 FROM "Reviews" r WHERE r."WriterId" = $1 AND r."BookId" = b."Id")) AS excluded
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
           AND (($2::text[] IS NULL AND $3::text[] IS NULL)
                OR b."Genre" = ANY($2) OR b."Isbn13" = ANY($3))`,
      [userId, genres.length ? genres : null, sourceIsbns],
    );

    let candidates: (RecommendationCandidate & { monthlyRank?: number; loanCount?: number })[];
    const byIsbn = new Map(books.map(book => [book.isbn13, book]));
    if (monthly) {
      candidates = monthly.flatMap(entry => {
        const registered = byIsbn.get(entry.isbn13);
        if (registered?.excluded) return [];
        const { rank, loanCount, ...info } = entry;
        const { excluded, ...book } = registered ?? {
          ...info, bookId: null, totalPages: 0, shelfCount: 0, likeCount: 0, reactionCount: 0, averageRating: null, excluded: false,
        };
        return [{ ...book, genre: book.genre || entry.genre || null, monthlyRank: rank }];
      });
    } else {
      candidates = books.filter(book => !lendingIsbns.has(book.isbn13) &&
        (genrePopularity || !book.excluded) && (!statSort || genres.length > 0 || book[statSort] > 0))
        .map(({ excluded, ...book }) => book);
      for (const { loanCount, category, ...entry } of lending ?? []) {
        const { excluded, ...book } = byIsbn.get(entry.isbn13) ?? {
          ...entry, bookId: null, shelfCount: 0, likeCount: 0, reactionCount: 0, averageRating: null, excluded: false,
        };
        candidates.push({ ...book, genre: entry.genre, loanCount });
      }
      if (lending === null && !candidates.length)
        throw new InvalidOperationError("선택한 장르의 인기 도서를 불러오지 못했어요. 잠시 후 다시 시도해주세요.");
    }

    candidates.sort((a, b) => {
      if (genrePopularity && a.loanCount !== b.loanCount) return (b.loanCount ?? -1) - (a.loanCount ?? -1);
      if (statSort && a[statSort] !== b[statSort]) return b[statSort] - a[statSort];
      if (sort === "averageRating" && a.averageRating !== b.averageRating)
        return (b.averageRating ?? -1) - (a.averageRating ?? -1);
      if (monthly) return 0; // The monthly service already returns rank order.
      return popularityOf(b) - popularityOf(a) || b.shelfCount - a.shelfCount || (b.bookId ?? 0) - (a.bookId ?? 0);
    });
    const highestPopularity = candidates.reduce((highest, book) => Math.max(highest, popularityOf(book)), 0);
    const limit = take > 0 ? Math.min(take, 50) : 10;

    return candidates.slice(0, limit).map(({ monthlyRank, loanCount, ...book }) => {
      const reasons: string[] = [];
      if (monthlyRank) reasons.push(`월간 인기 ${monthlyRank}위`);
      if (genres.length && !genre) reasons.push(`선호 장르 '${book.genre}'`);
      if (loanCount) reasons.push(`도서관에서 ${loanCount.toLocaleString("ko-KR")}회 대출된 책`);
      if (book.shelfCount > 0) reasons.push(`독자 ${book.shelfCount}명이 내 책장에 담은 책`);
      if (book.likeCount > 0) reasons.push(`독자 ${book.likeCount}명이 좋아요를 누른 책`);
      return {
        ...book,
        score: highestPopularity ? Math.round(popularityOf(book) / highestPopularity * 1000) / 1000 : 0,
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
