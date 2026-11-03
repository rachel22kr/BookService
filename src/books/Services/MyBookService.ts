import { AppDbContext, BOOK_COLUMNS, USER_BOOK_COLUMNS } from "../../Data/AppDbContext";
import { Book } from "../../Data/Entities/Book";
import { UserBook } from "../../Data/Entities/UserBook";
import { BadHttpRequestError, InvalidOperationError } from "../../Common/Http/Errors";
import { isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { AddMyBookDto } from "../Dtos/AddMyBookDto";
import { MyBookDto } from "../Dtos/MyBookDto";
import { UpdatePageDto } from "../Dtos/UpdatePageDto";
import { IBookService } from "./IBookService";
import { IMyBookService } from "./IMyBookService";

export class MyBookService implements IMyBookService {
  constructor(private readonly db: AppDbContext, private readonly bookService: IBookService) {}

  // 위시리스트 추가: ISBN13으로 책을 찾고, 없으면 알라딘에서 가져와 Book 생성 → UserBook 생성
  async addBook(userId: number, dto: AddMyBookDto): Promise<MyBookDto> {
    if (isNullOrWhiteSpace(dto.isbn13))
      throw new BadHttpRequestError("ISBN13이 필요합니다.");

    // 책장 3권 제한 (백엔드 검증)
    const countResult = await this.db.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM "UserBooks" WHERE "UserId" = $1`,
      [userId]
    );
    if (countResult.rows[0].count >= 3)
      throw new InvalidOperationError("책장에는 최대 3권까지 담을 수 있습니다.");

    const isbn = dto.isbn13.trim();

    // 1. Book upsert (ISBN13 기준 dedup)
    let book: Book | undefined = (
      await this.db.query<Book>(`SELECT ${BOOK_COLUMNS} FROM "Books" WHERE "Isbn13" = $1 LIMIT 1`, [isbn])
    ).rows[0];
    if (!book) {
      const aladin = await this.bookService.lookupAladin(isbn);
      if (!aladin) throw new InvalidOperationError("알라딘에서 해당 책을 찾을 수 없습니다.");
      if (aladin.isbn13?.trim() !== isbn)
        throw new InvalidOperationError("조회한 도서의 ISBN이 요청과 일치하지 않습니다.");

      book = (
        await this.db.query<Book>(
          `INSERT INTO "Books" ("Title", "Author", "TotalPages", "Isbn13", "Publisher", "Cover", "CreatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING ${BOOK_COLUMNS}`,
          [aladin.title, aladin.author, aladin.totalPages, aladin.isbn13, aladin.publisher, aladin.cover, new Date()]
        )
      ).rows[0];
    }

    // 2. 이미 위시리스트에 있는지 체크
    const exists = await this.db.query(
      `SELECT 1 FROM "UserBooks" WHERE "UserId" = $1 AND "BookId" = $2 LIMIT 1`,
      [userId, book.id]
    );
    if ((exists.rowCount ?? 0) > 0)
      throw new InvalidOperationError("이미 위시리스트에 등록된 책입니다.");

    // 3. UserBook 생성
    const userBook = (
      await this.db.query<UserBook>(
        `INSERT INTO "UserBooks" ("UserId", "BookId", "CurrentPage", "AddedAt")
         VALUES ($1, $2, $3, $4)
         RETURNING ${USER_BOOK_COLUMNS}`,
        [userId, book.id, 0, new Date()]
      )
    ).rows[0];

    return toDto(book, userBook);
  }

  async getMyBooks(userId: number): Promise<MyBookDto[]> {
    const result = await this.db.query<MyBookDto>(
      `SELECT b."Id" AS "bookId", b."Title" AS title, b."Author" AS author,
              b."TotalPages" AS "totalPages", b."Cover" AS cover, b."Publisher" AS publisher,
              b."Isbn13" AS isbn13, ub."CurrentPage" AS "currentPage", ub."AddedAt" AS "addedAt"
       FROM "UserBooks" ub
       INNER JOIN "Books" b ON ub."BookId" = b."Id"
       WHERE ub."UserId" = $1
       ORDER BY ub."AddedAt" DESC`,
      [userId]
    );
    return result.rows;
  }

  async removeBook(userId: number, bookId: number): Promise<void> {
    const userBook = await this.findUserBook(userId, bookId);

    await this.db.query(`DELETE FROM "UserBooks" WHERE "Id" = $1`, [userBook.id]);
  }

  async updatePage(userId: number, bookId: number, dto: UpdatePageDto): Promise<MyBookDto> {
    if (dto.currentPage < 0)
      throw new BadHttpRequestError("페이지는 0 이상이어야 합니다.");

    const userBook = await this.findUserBook(userId, bookId);

    const book = (
      await this.db.query<Book>(`SELECT ${BOOK_COLUMNS} FROM "Books" WHERE "Id" = $1 LIMIT 1`, [bookId])
    ).rows[0];
    if (!book) throw new InvalidOperationError("Sequence contains no elements");

    if (book.totalPages > 0 && dto.currentPage > book.totalPages)
      throw new BadHttpRequestError(`페이지는 총 페이지 수(${book.totalPages})를 넘을 수 없습니다.`);

    userBook.currentPage = dto.currentPage;
    await this.db.query(`UPDATE "UserBooks" SET "CurrentPage" = $1 WHERE "Id" = $2`, [
      userBook.currentPage,
      userBook.id,
    ]);

    return toDto(book, userBook);
  }

  private async findUserBook(userId: number, bookId: number): Promise<UserBook> {
    const userBook = (
      await this.db.query<UserBook>(
        `SELECT ${USER_BOOK_COLUMNS} FROM "UserBooks" WHERE "UserId" = $1 AND "BookId" = $2 LIMIT 1`,
        [userId, bookId]
      )
    ).rows[0];
    if (!userBook) throw new InvalidOperationError("위시리스트에 없는 책입니다.");
    return userBook;
  }
}

function toDto(book: Book, userBook: UserBook): MyBookDto {
  return {
    bookId: book.id,
    title: book.title,
    author: book.author,
    totalPages: book.totalPages,
    cover: book.cover,
    publisher: book.publisher,
    isbn13: book.isbn13,
    currentPage: userBook.currentPage,
    addedAt: userBook.addedAt,
  };
}
