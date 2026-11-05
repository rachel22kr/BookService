import { AppDbContext, BOOK_COLUMNS } from "../../Data/AppDbContext";
import { Book } from "../../Data/Entities/Book";
import { InvalidOperationError } from "../../Common/Http/Errors";
import { BookSearchResultDto } from "../Dtos/BookSearchResultDto";
import { genreOf } from "../Genre";
import { IBookService } from "./IBookService";

// ISBN13으로 Books에서 찾고, 없으면 외부 API에서 가져와 저장 (ISBN13 기준 dedup)
// 책장 추가와 읽고 싶은 책(좋아요)이 같이 사용
export async function findOrCreateBookByIsbn(
  db: AppDbContext,
  bookService: IBookService,
  isbn: string
): Promise<Book> {
  const existing = (
    await db.query<Book>(`SELECT ${BOOK_COLUMNS} FROM "Books" WHERE "Isbn13" = $1 LIMIT 1`, [isbn])
  ).rows[0];
  if (existing) return existing;

  const found = await lookupExternal(bookService, isbn);
  if (!found) throw new InvalidOperationError("해당 책 정보를 찾을 수 없습니다.");
  if (found.isbn13?.trim() !== isbn)
    throw new InvalidOperationError("조회한 도서의 ISBN이 요청과 일치하지 않습니다.");

  return (
    await db.query<Book>(
      `INSERT INTO "Books" ("Title", "Author", "TotalPages", "Isbn13", "Publisher", "Cover", "Category", "Genre", "CreatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING ${BOOK_COLUMNS}`,
      [found.title, found.author, found.totalPages, found.isbn13, found.publisher, found.cover,
       found.category || null, genreOf(found.category), new Date()]
    )
  ).rows[0];
}

// 페이지 수가 필요하므로 알라딘 단건 조회 우선, 알라딘에 없는 책만 카카오로 대체 (페이지 수 0)
// 알라딘 장애·설정 오류는 그대로 오류로 돌려줌: 카카오로 저장하면 페이지 수 0인 책이 DB에 계속 남기 때문
async function lookupExternal(bookService: IBookService, isbn: string): Promise<BookSearchResultDto | null> {
  const aladin = await bookService.lookupAladin(isbn);
  if (aladin) return aladin;
  return await bookService.lookupKakao(isbn);
}
