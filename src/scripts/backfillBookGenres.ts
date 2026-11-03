import { configuration } from "../Common/Configuration";
import { createDbContext } from "../Data/AppDbContext";
import { genreOf } from "../books/Genre";
import { BookService } from "../books/Services/BookService";

// 장르가 비어 있는 기존 책을 알라딘 단건 조회로 채움 (한 번만 실행하면 됨)
// 실행: npm run backfill:genres  (서버를 한 번 띄워 마이그레이션이 적용된 뒤)
async function main() {
  const connectionString = configuration.getConnectionString("DefaultConnection");
  if (!connectionString) throw new Error("ConnectionStrings__DefaultConnection 환경변수가 설정되지 않았습니다.");
  const db = createDbContext(connectionString);
  const bookService = new BookService(db, configuration);

  try {
    const books = await db.query<{ id: number; isbn13: string }>(
      `SELECT "Id" AS id, "Isbn13" AS isbn13 FROM "Books"
       WHERE "Genre" IS NULL AND "Isbn13" IS NOT NULL AND "Isbn13" <> '' ORDER BY "Id"`
    );
    let updated = 0;
    for (const book of books.rows) {
      try {
        const found = await bookService.lookupAladin(book.isbn13);
        const genre = genreOf(found?.category);
        if (!genre) {
          console.log(`- #${book.id} ${book.isbn13}: 알라딘 카테고리 없음`);
          continue;
        }
        await db.query(`UPDATE "Books" SET "Category" = $1, "Genre" = $2 WHERE "Id" = $3`, [found!.category, genre, book.id]);
        updated++;
        console.log(`✓ #${book.id} ${book.isbn13}: ${genre}`);
      } catch (ex) {
        console.warn(`! #${book.id} ${book.isbn13}: ${ex instanceof Error ? ex.message : String(ex)}`);
      }
    }
    console.log(`완료: ${books.rows.length}권 중 ${updated}권 장르 채움`);
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
