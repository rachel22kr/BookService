import { configuration } from "../Common/Configuration";
import { createDbContext } from "../Data/AppDbContext";
import { genreOf } from "../books/Genre";
import { BookService } from "../books/Services/BookService";

// 장르가 비었거나 페이지 수가 0인 책을 알라딘 단건 조회로 채움 (이미 있는 값은 덮어쓰지 않음)
// - 장르: 이번 변경 전에 등록된 책
// - 페이지 수: 알라딘에 없어 카카오로 등록된 책 (나중에 알라딘에 생겼을 수 있음)
// 실행: npm run build 후 npm run backfill:books  (운영 컨테이너: node dist/scripts/backfillBookDetails.js)
// 여러 번 실행해도 안전함
async function main() {
  const connectionString = configuration.getConnectionString("DefaultConnection");
  if (!connectionString) throw new Error("ConnectionStrings__DefaultConnection 환경변수가 설정되지 않았습니다.");
  const db = createDbContext(connectionString);
  const bookService = new BookService(db, configuration);

  try {
    const books = await db.query<{ id: number; isbn13: string }>(
      `SELECT "Id" AS id, "Isbn13" AS isbn13 FROM "Books"
       WHERE ("Genre" IS NULL OR "TotalPages" = 0) AND "Isbn13" IS NOT NULL AND "Isbn13" <> ''
       ORDER BY "Id"`
    );
    let updated = 0;
    for (const book of books.rows) {
      try {
        const found = await bookService.lookupAladin(book.isbn13);
        if (!found) {
          console.log(`- #${book.id} ${book.isbn13}: 알라딘에 없음`);
          continue;
        }
        const genre = genreOf(found.category);
        const result = await db.query(
          `UPDATE "Books" SET
             "Category"   = COALESCE("Category", $1),
             "Genre"      = COALESCE("Genre", $2),
             "TotalPages" = CASE WHEN "TotalPages" = 0 THEN $3 ELSE "TotalPages" END
           WHERE "Id" = $4
             AND (("Genre" IS NULL AND $2::text IS NOT NULL) OR ("TotalPages" = 0 AND $3 > 0))`,
          [found.category || null, genre, found.totalPages, book.id]
        );
        if ((result.rowCount ?? 0) > 0) {
          updated++;
          console.log(`✓ #${book.id} ${book.isbn13}: 장르=${genre ?? "-"}, 페이지=${found.totalPages}`);
        } else {
          console.log(`- #${book.id} ${book.isbn13}: 알라딘에도 장르·페이지 정보 없음`);
        }
      } catch (ex) {
        console.warn(`! #${book.id} ${book.isbn13}: ${ex instanceof Error ? ex.message : String(ex)}`);
      }
    }
    console.log(`완료: 대상 ${books.rows.length}권 중 ${updated}권 갱신`);
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
