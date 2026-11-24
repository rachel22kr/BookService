import { AppDbContext } from "../../Data/AppDbContext";

export interface PrivateBookMemo {
  id: number;
  bookId: number;
  content: string;
  page: number | null;
  createdAt: Date;
}

const memoFields = `"Id" AS id, "BookId" AS "bookId", "Content" AS content, "Page" AS page, "CreatedAt" AS "createdAt"`;

export class PrivateBookMemoService {
  constructor(private readonly db: AppDbContext) {}

  async list(userId: number, bookId: number): Promise<PrivateBookMemo[]> {
    const { rows } = await this.db.query<PrivateBookMemo>(
      `SELECT ${memoFields} FROM "PrivateBookMemos"
       WHERE "UserId" = $1 AND "BookId" = $2 ORDER BY "Id"`,
      [userId, bookId],
    );
    return rows;
  }

  async save(userId: number, bookId: number, content: string, page: number | null): Promise<PrivateBookMemo | null> {
    const { rows } = await this.db.query<PrivateBookMemo>(
      `INSERT INTO "PrivateBookMemos" ("UserId", "BookId", "Content", "Page")
       SELECT "UserId", "BookId", $3, $4 FROM "UserBooks"
       WHERE "UserId" = $1 AND "BookId" = $2
       RETURNING ${memoFields}`,
      [userId, bookId, content, page],
    );
    return rows[0] ?? null;
  }

  async remove(userId: number, bookId: number, memoId: number): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `DELETE FROM "PrivateBookMemos" WHERE "UserId" = $1 AND "BookId" = $2 AND "Id" = $3`,
      [userId, bookId, memoId],
    );
    return rowCount === 1;
  }
}
