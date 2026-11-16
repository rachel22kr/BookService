import type { PoolClient } from "pg";
import { AppDbContext, BOOK_COLUMNS, USER_BOOK_COLUMNS } from "../../Data/AppDbContext";
import { Book } from "../../Data/Entities/Book";
import { UserBook } from "../../Data/Entities/UserBook";
import { BadHttpRequestError, InvalidOperationError } from "../../Common/Http/Errors";
import { isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { AddMyBookDto } from "../Dtos/AddMyBookDto";
import { MyBookDto } from "../Dtos/MyBookDto";
import { UpdatePageDto } from "../Dtos/UpdatePageDto";
import { readingStatusOf, ReadingStatus } from "../ReadingStatus";
import { findOrCreateBookByIsbn } from "./BookCatalog";
import { IBookService } from "./IBookService";
import { IMyBookService } from "./IMyBookService";

const MAX_ACTIVE_BOOKS = 3;

export class MyBookService implements IMyBookService {
  constructor(private readonly db: AppDbContext, private readonly bookService: IBookService) {}

  // 위시리스트 추가: ISBN13으로 책을 찾고, 없으면 외부 API에서 가져와 Book 생성 → UserBook 생성
  async addBook(userId: number, dto: AddMyBookDto): Promise<MyBookDto> {
    if (isNullOrWhiteSpace(dto.isbn13))
      throw new BadHttpRequestError("ISBN13이 필요합니다.");

    // Check before the external lookup and again under the lock before inserting.
    await this.ensureActiveBookSlot(this.db, userId);
    const book = await findOrCreateBookByIsbn(this.db, this.bookService, dto.isbn13.trim());

    return this.withShelfLock(userId, async client => {
      const exists = await client.query(
        `SELECT 1 FROM "UserBooks" WHERE "UserId" = $1 AND "BookId" = $2 LIMIT 1`,
        [userId, book.id]
      );
      if ((exists.rowCount ?? 0) > 0)
        throw new InvalidOperationError("이미 위시리스트에 등록된 책입니다.");

      await this.ensureActiveBookSlot(client, userId);
      const { rows: [userBook] } = await client.query<UserBook>(
        `INSERT INTO "UserBooks" ("UserId", "BookId", "CurrentPage", "AddedAt")
         VALUES ($1, $2, $3, $4)
         RETURNING ${USER_BOOK_COLUMNS}`,
        [userId, book.id, 0, new Date()]
      );
      return toDto(book, userBook);
    });
  }

  async getMyBooks(userId: number): Promise<MyBookDto[]> {
    const result = await this.db.query<Omit<MyBookDto, "status">>(
      `SELECT b."Id" AS "bookId", b."Title" AS title, b."Author" AS author,
              b."TotalPages" AS "totalPages", b."Cover" AS cover, b."Publisher" AS publisher,
              b."Isbn13" AS isbn13, ub."CurrentPage" AS "currentPage",
              ub."CompletedManually" AS "completedManually", ub."ActiveStatusOverride" AS "activeStatusOverride",
              ub."AddedAt" AS "addedAt"
       FROM "UserBooks" ub
       INNER JOIN "Books" b ON ub."BookId" = b."Id"
       WHERE ub."UserId" = $1
       ORDER BY ub."AddedAt" DESC`,
      [userId]
    );
    return result.rows.map(row => ({
      ...row,
      status: readingStatusOf(row.currentPage, row.totalPages, row.completedManually, row.activeStatusOverride),
    }));
  }

  async removeBook(userId: number, bookId: number): Promise<void> {
    await this.withShelfLock(userId, async client => {
      const userBook = await this.findUserBook(client, userId, bookId);
      await client.query(`DELETE FROM "UserBooks" WHERE "Id" = $1`, [userBook.id]);
    });
  }

  async updatePage(userId: number, bookId: number, dto: UpdatePageDto): Promise<MyBookDto> {
    if (dto.currentPage < 0)
      throw new BadHttpRequestError("페이지는 0 이상이어야 합니다.");

    return this.withShelfLock(userId, async client => {
      const userBook = await this.findUserBook(client, userId, bookId);
      const book = await this.findBook(client, bookId);

      if (book.totalPages > 0 && dto.currentPage > book.totalPages)
        throw new BadHttpRequestError(`페이지는 총 페이지 수(${book.totalPages})를 넘을 수 없습니다.`);

      const wasCompleted = statusOf(userBook, book) === "Completed";
      const willBeCompleted = readingStatusOf(dto.currentPage, book.totalPages, userBook.completedManually) === "Completed";
      if (wasCompleted && !willBeCompleted) await this.ensureActiveBookSlot(client, userId);

      await client.query(
        `UPDATE "UserBooks" SET "CurrentPage" = $1, "ActiveStatusOverride" = NULL WHERE "Id" = $2`,
        [dto.currentPage, userBook.id]
      );
      return toDto(book, { ...userBook, currentPage: dto.currentPage, activeStatusOverride: null });
    });
  }

  async setCompletion(userId: number, bookId: number, completed: boolean): Promise<MyBookDto> {
    return this.withShelfLock(userId, async client => {
      const userBook = await this.findUserBook(client, userId, bookId);
      const book = await this.findBook(client, bookId);
      if (userBook.completedManually === completed) return toDto(book, userBook);
      return this.saveReadingStatus(client, userBook, book, completed ? "Completed" : null);
    });
  }

  async setReadingStatus(userId: number, bookId: number, status: ReadingStatus): Promise<MyBookDto> {
    return this.withShelfLock(userId, async client => {
      const userBook = await this.findUserBook(client, userId, bookId);
      const book = await this.findBook(client, bookId);
      return this.saveReadingStatus(client, userBook, book, status);
    });
  }

  private async saveReadingStatus(
    client: PoolClient, userBook: UserBook, book: Book, status: ReadingStatus | null
  ): Promise<MyBookDto> {
    if (status !== null && book.totalPages > 0 && !userBook.completedManually && !userBook.activeStatusOverride)
      throw new BadHttpRequestError("전체 페이지 정보가 없는 책은 독서 상태를 직접 바꿀 수 있습니다.");

    const updated = {
      ...userBook,
      completedManually: status === "Completed",
      activeStatusOverride: status === "Completed" ? null : status,
    };
    if (statusOf(userBook, book) === "Completed" && statusOf(updated, book) !== "Completed")
      await this.ensureActiveBookSlot(client, userBook.userId);

    await client.query(
      `UPDATE "UserBooks" SET "CompletedManually" = $1, "ActiveStatusOverride" = $2 WHERE "Id" = $3`,
      [updated.completedManually, updated.activeStatusOverride, userBook.id]
    );
    return toDto(book, updated);
  }

  private async ensureActiveBookSlot(db: Pick<AppDbContext, "query">, userId: number): Promise<void> {
    const { rows: [{ count }] } = await db.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
       FROM "UserBooks" ub
       INNER JOIN "Books" b ON b."Id" = ub."BookId"
       WHERE ub."UserId" = $1 AND NOT ub."CompletedManually"
         AND (ub."ActiveStatusOverride" IS NOT NULL OR b."TotalPages" <= 0 OR ub."CurrentPage" < b."TotalPages")`,
      [userId]
    );
    if (count >= MAX_ACTIVE_BOOKS)
      throw new InvalidOperationError(`읽기 전과 읽는 중인 책은 합쳐서 최대 ${MAX_ACTIVE_BOOKS}권까지 담을 수 있습니다.`);
  }

  private async withShelfLock<T>(userId: number, action: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      // Serialize changes to this user's shelf, including reopening a completed book.
      await client.query(`SELECT "Id" FROM "Users" WHERE "Id" = $1 FOR NO KEY UPDATE`, [userId]);
      const result = await action(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async findBook(client: PoolClient, bookId: number): Promise<Book> {
    const { rows: [book] } = await client.query<Book>(
      `SELECT ${BOOK_COLUMNS} FROM "Books" WHERE "Id" = $1 LIMIT 1`, [bookId]
    );
    if (!book) throw new InvalidOperationError("Sequence contains no elements");
    return book;
  }

  private async findUserBook(client: PoolClient, userId: number, bookId: number): Promise<UserBook> {
    const { rows: [userBook] } = await client.query<UserBook>(
      `SELECT ${USER_BOOK_COLUMNS} FROM "UserBooks" WHERE "UserId" = $1 AND "BookId" = $2 LIMIT 1`,
      [userId, bookId]
    );
    if (!userBook) throw new InvalidOperationError("위시리스트에 없는 책입니다.");
    return userBook;
  }
}

function statusOf(userBook: UserBook, book: Book): ReadingStatus {
  return readingStatusOf(userBook.currentPage, book.totalPages, userBook.completedManually, userBook.activeStatusOverride);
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
    completedManually: userBook.completedManually,
    activeStatusOverride: userBook.activeStatusOverride,
    status: statusOf(userBook, book),
    addedAt: userBook.addedAt,
  };
}
