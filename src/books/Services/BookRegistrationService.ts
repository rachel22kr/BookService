import { AppDbContext, BOOK_COLUMNS } from "../../Data/AppDbContext";
import { Book } from "../../Data/Entities/Book";
import { TooManyRequestsError } from "../../Common/Http/Errors";
import { RegisterBookDto, RegisterBookSource, RegisteredBookDto } from "../Dtos/RegisterBookDto";
import { validateManualBook } from "../ManualBookValidator";
import { findOrCreateBookByIsbn } from "./BookCatalog";
import { IBookService } from "./IBookService";

// 사용자 한 명이 하루(24시간)에 직접 등록할 수 있는 책 수 (스팸·대량 오염 방지)
export const MANUAL_REGISTRATION_DAILY_LIMIT = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

function isUniqueViolation(err: unknown): boolean {
  return !!err && typeof err === "object" && (err as { code?: string }).code === "23505";
}

function toDto(book: Book, source: RegisterBookSource): RegisteredBookDto {
  return {
    bookId: book.id,
    title: book.title,
    author: book.author,
    publisher: book.publisher,
    totalPages: book.totalPages,
    isbn13: book.isbn13 ?? "",
    cover: book.cover,
    genre: book.genre,
    source,
  };
}

// 도서 직접 등록 (검색에 나오지 않는 책)
// 1. 입력값 검증 (비정상 데이터 거부)
// 2. 이미 DB에 있는 ISBN → 그 책을 그대로 반환 (기존 정보 덮어쓰기 금지)
// 3. 외부 도서 API에 있는 ISBN → 사용자 입력 대신 공식 정보로 등록 (실제 책 ISBN에 가짜 제목 붙이기 방지)
// 4. 어디에도 없으면 하루 등록 한도 확인 후 사용자 입력으로 등록 (등록자 기록)
export class BookRegistrationService {
  constructor(
    private readonly db: AppDbContext,
    private readonly bookService: IBookService,
    private readonly now: () => Date = () => new Date()
  ) {}

  async registerBook(userId: number, dto: RegisterBookDto): Promise<RegisteredBookDto> {
    const input = validateManualBook(dto);

    const existing = await this.findByIsbn(input.isbn13);
    if (existing) return toDto(existing, "existing");

    // 외부 API 장애·키 없음은 그대로 오류 (확인 못 한 ISBN을 직접 등록으로 넘기지 않음)
    const official = await this.bookService.lookupByIsbn(input.isbn13);
    if (official && official.isbn13?.trim() === input.isbn13) {
      const book = await findOrCreateBookByIsbn(this.db, this.bookService, input.isbn13);
      return toDto(book, "external");
    }

    await this.checkDailyLimit(userId);

    try {
      const book = (
        await this.db.query<Book>(
          `INSERT INTO "Books" ("Title", "Author", "TotalPages", "Isbn13", "Publisher", "Cover", "Category", "Genre", "RegisteredBy", "CreatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9)
           RETURNING ${BOOK_COLUMNS}`,
          [input.title, input.author, input.totalPages, input.isbn13, input.publisher, input.cover,
           input.genre, userId, this.now()]
        )
      ).rows[0];
      // 감사 로그: 사용자 입력(제목 등)은 남기지 않고 식별자만
      console.info(`[도서 직접 등록] userId=${userId} bookId=${book.id} isbn13=${book.isbn13}`);
      return toDto(book, "manual");
    } catch (err) {
      // 동시에 같은 ISBN을 등록한 경우: 먼저 들어간 책을 반환
      if (isUniqueViolation(err)) {
        const raced = await this.findByIsbn(input.isbn13);
        if (raced) return toDto(raced, "existing");
      }
      throw err;
    }
  }

  private async findByIsbn(isbn13: string): Promise<Book | undefined> {
    return (
      await this.db.query<Book>(`SELECT ${BOOK_COLUMNS} FROM "Books" WHERE "Isbn13" = $1 LIMIT 1`, [isbn13])
    ).rows[0];
  }

  private async checkDailyLimit(userId: number): Promise<void> {
    const since = new Date(this.now().getTime() - DAY_MS);
    const { count } = (
      await this.db.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "Books" WHERE "RegisteredBy" = $1 AND "CreatedAt" > $2`,
        [userId, since]
      )
    ).rows[0];
    if (count >= MANUAL_REGISTRATION_DAILY_LIMIT)
      throw new TooManyRequestsError(
        `직접 등록은 하루에 ${MANUAL_REGISTRATION_DAILY_LIMIT}권까지 할 수 있습니다. 내일 다시 시도해주세요.`
      );
  }
}
