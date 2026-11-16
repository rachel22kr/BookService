import { AppDbContext } from "../../Data/AppDbContext";
import { BadHttpRequestError } from "../../Common/Http/Errors";
import { isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { findOrCreateBookByIsbn } from "../../books/Services/BookCatalog";
import { IBookService } from "../../books/Services/IBookService";
import { LikeBookDto } from "../Dtos/LikeBookDto";
import { LikedBookDto } from "../Dtos/LikedBookDto";
import { ILikeService } from "./ILikeService";

const LIKED_BOOK_COLUMNS = `
  b."Id" AS "bookId", b."Title" AS title, b."Author" AS author,
  b."TotalPages" AS "totalPages", b."Cover" AS cover, b."Publisher" AS publisher,
  b."Isbn13" AS isbn13, bl."CreatedAt" AS "likedAt",
  EXISTS (SELECT 1 FROM "UserBooks" ub WHERE ub."UserId" = bl."UserId" AND ub."BookId" = bl."BookId") AS "inShelf"`;

// 읽고 싶은 책(책 좋아요). 책장(읽기 전과 읽는 중 합계 최대 3권)과 별개이며 개수 제한 없음.
// 좋아요/취소는 반복해도 결과가 같음 (프론트는 하트 상태에 맞춰 요청만 보내면 됨)
export class LikeService implements ILikeService {
  constructor(private readonly db: AppDbContext, private readonly bookService: IBookService) {}

  async getLikedBooks(userId: number): Promise<LikedBookDto[]> {
    const result = await this.db.query<LikedBookDto>(
      `SELECT ${LIKED_BOOK_COLUMNS}
       FROM "BookLikes" bl
       INNER JOIN "Books" b ON bl."BookId" = b."Id"
       WHERE bl."UserId" = $1
       ORDER BY bl."CreatedAt" DESC`,
      [userId]
    );
    return result.rows;
  }

  async likeBook(userId: number, dto: LikeBookDto): Promise<LikedBookDto> {
    if (isNullOrWhiteSpace(dto.isbn13))
      throw new BadHttpRequestError("ISBN13이 필요합니다.");

    const book = await findOrCreateBookByIsbn(this.db, this.bookService, dto.isbn13.trim());

    // 이미 좋아요한 책이면 그대로 두고 기존 항목을 돌려줌 (동시 요청도 UNIQUE 인덱스로 1건만)
    await this.db.query(
      `INSERT INTO "BookLikes" ("UserId", "BookId", "CreatedAt") VALUES ($1, $2, $3)
       ON CONFLICT ("UserId", "BookId") DO NOTHING`,
      [userId, book.id, new Date()]
    );

    return (
      await this.db.query<LikedBookDto>(
        `SELECT ${LIKED_BOOK_COLUMNS}
         FROM "BookLikes" bl
         INNER JOIN "Books" b ON bl."BookId" = b."Id"
         WHERE bl."UserId" = $1 AND bl."BookId" = $2`,
        [userId, book.id]
      )
    ).rows[0];
  }

  async unlikeBook(userId: number, bookId: number): Promise<void> {
    await this.db.query(`DELETE FROM "BookLikes" WHERE "UserId" = $1 AND "BookId" = $2`, [userId, bookId]);
  }
}
