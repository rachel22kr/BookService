import { configuration } from "../Common/Configuration";
import { createDbContext } from "../Data/AppDbContext";
import { BookService } from "../books/Services/BookService";

// 장르가 비었거나 페이지 수가 0인 책을 국립중앙도서관 서지정보로 채움 (이미 있는 값은 덮어쓰지 않음)
// - 국립중앙도서관 키 설정 전이나 조회 실패 때 등록된 책
// 실행: npm run build 후 npm run backfill:books  (운영 컨테이너: node dist/scripts/backfillBookDetails.js)
// 여러 번 실행해도 안전함
async function main() {
  const connectionString = configuration.getConnectionString("DefaultConnection");
  if (!connectionString) throw new Error("ConnectionStrings__DefaultConnection 환경변수가 설정되지 않았습니다.");
  if (!configuration.get("Nl:CertKey")) throw new Error("Nl__CertKey(국립중앙도서관 인증키) 환경변수가 설정되지 않았습니다.");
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
        const found = await bookService.lookupSeoji(book.isbn13);
        if (!found) {
          console.log(`- #${book.id} ${book.isbn13}: 서지정보에 없음`);
          continue;
        }
        const result = await db.query(
          `UPDATE "Books" SET
             "Category"   = COALESCE("Category", $1),
             "Genre"      = COALESCE("Genre", $2),
             "TotalPages" = CASE WHEN "TotalPages" = 0 THEN $3 ELSE "TotalPages" END
           WHERE "Id" = $4
             AND (("Genre" IS NULL AND $2::text IS NOT NULL) OR ("TotalPages" = 0 AND $3 > 0))`,
          [found.category || null, found.genre || null, found.totalPages, book.id]
        );
        if ((result.rowCount ?? 0) > 0) {
          updated++;
          console.log(`✓ #${book.id} ${book.isbn13}: 장르=${found.genre || "-"}, 페이지=${found.totalPages}`);
        } else {
          console.log(`- #${book.id} ${book.isbn13}: 서지정보에도 장르·페이지 정보 없음`);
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
