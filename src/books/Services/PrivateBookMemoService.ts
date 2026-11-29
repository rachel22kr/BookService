import { randomUUID } from "crypto";
import { PoolClient } from "pg";
import { AppDbContext } from "../../Data/AppDbContext";

export class MemoError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}
type MemoInput = { id: string; content: string; page: number | null };
type MemoState = { version: number; draft: MemoInput | null; memos: (MemoInput & { updatedAt: Date })[] };

export function validateMemo(input: unknown, totalPages: number, draft = false): MemoInput {
  const memo = input as MemoInput;
  if (!memo || typeof memo.id !== "string" || !/^[\w-]{1,100}$/.test(memo.id)
    || typeof memo.content !== "string" || (!draft && !memo.content.trim()) || Array.from(memo.content).length > 5000)
    throw new MemoError(400, "메모는 1~5,000자로 입력해주세요.");
  if (memo.page !== null && (!Number.isSafeInteger(memo.page) || memo.page < 1 || memo.page > 2147483647
    || (totalPages > 0 && memo.page > totalPages))) throw new MemoError(400, "메모 페이지를 확인해주세요.");
  return { id: memo.id, content: memo.content, page: memo.page };
}
const memoFields = `"Id"::text AS id, "BookId" AS "bookId", "Content" AS content, "Page" AS page, "CreatedAt" AS "createdAt", "UpdatedAt" AS "updatedAt"`;

export class PrivateBookMemoService {
  constructor(private readonly db: AppDbContext) {}

  // Preserve main's original list response for existing clients.
  async list(userId: number, bookId: number) {
    const { rows } = await this.db.query(`SELECT "Id" AS id, "BookId" AS "bookId", "Content" AS content,
      "Page" AS page, "CreatedAt" AS "createdAt" FROM "PrivateBookMemos"
      WHERE "UserId" = $1 AND "BookId" = $2 ORDER BY "Id"`, [userId, bookId]);
    return rows;
  }

  async all(userId: number) {
    const { rows } = await this.db.query(`SELECT m."Id"::text AS id, m."Content" AS content, m."Page" AS page,
      m."CreatedAt" AS "createdAt", m."UpdatedAt" AS "updatedAt", b."Id" AS "bookId", b."Isbn13" AS isbn13,
      b."Title" AS title, b."Author" AS author, b."Cover" AS cover, b."TotalPages" AS "totalPages", b."Publisher" AS publisher
      FROM "PrivateBookMemos" m JOIN "Books" b ON b."Id" = m."BookId"
      WHERE m."UserId" = $1 ORDER BY m."UpdatedAt" DESC, m."Id" DESC`, [userId]);
    const groups = new Map<number, { bookKey: string; book: object; memos: object[] }>();
    for (const row of rows) {
      const { id, content, page, createdAt, updatedAt, ...book } = row;
      if (!groups.has(book.bookId)) groups.set(book.bookId, { bookKey: `book-${book.bookId}`, book, memos: [] });
      groups.get(book.bookId)!.memos.push({ id, content, page, createdAt, updatedAt });
    }
    return [...groups.values()];
  }

  async state(userId: number, bookId: number): Promise<MemoState> {
    const result = await this.db.query<MemoState>(`SELECT COALESCE(d."Version", 0) AS version, d."Draft" AS draft,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id', m."Id"::text, 'content', m."Content", 'page', m."Page",
        'updatedAt', m."UpdatedAt") ORDER BY m."UpdatedAt" DESC, m."Id" DESC)
        FROM "PrivateBookMemos" m WHERE m."UserId" = $1 AND m."BookId" = b."Id"), '[]'::jsonb) AS memos
      FROM "Books" b LEFT JOIN "PrivateBookMemoDrafts" d ON d."BookId" = b."Id" AND d."UserId" = $1
      WHERE b."Id" = $2`, [userId, bookId]);
    if (!result.rows[0]) throw new MemoError(404, "책을 찾을 수 없어요.");
    return result.rows[0];
  }

  private async insert(client: PoolClient, userId: number, bookId: number, memo: MemoInput) {
    await client.query(`INSERT INTO "PrivateBookMemos" ("UserId", "BookId", "Content", "Page", "ClientId")
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT ("UserId", "BookId", "ClientId") DO NOTHING`,
      [userId, bookId, memo.content, memo.page, memo.id]);
  }

  async change(userId: number, bookId: number, input: unknown, checkVersion = true) {
    const body = input as { type: string; version: number; id?: string; memo?: MemoInput; memos?: MemoInput[]; draft?: MemoInput };
    if (!body || (checkVersion && (!Number.isInteger(body.version) || body.version < 0 || body.version > 2147483646)))
      throw new MemoError(400, "메모 버전을 확인해주세요.");
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const book = (await client.query<{ totalPages: number }>(`SELECT "TotalPages" AS "totalPages" FROM "Books" WHERE "Id" = $1`, [bookId])).rows[0];
      if (!book) throw new MemoError(404, "책을 찾을 수 없어요.");
      await client.query(`INSERT INTO "PrivateBookMemoDrafts" ("UserId", "BookId") VALUES ($1, $2) ON CONFLICT DO NOTHING`, [userId, bookId]);
      const state = (await client.query<{ version: number; draft: MemoInput | null }>(`SELECT "Version" AS version, "Draft" AS draft
        FROM "PrivateBookMemoDrafts" WHERE "UserId" = $1 AND "BookId" = $2 FOR UPDATE`, [userId, bookId])).rows[0];
      if (checkVersion && state.version !== body.version)
        throw new MemoError(409, "다른 화면에서 메모가 변경됐어요. 입력을 복사한 뒤 최신 메모를 불러와주세요.");
      const editing = body.type === "save" && /^\d+$/.test(body.memo?.id ?? "");
      if (body.type === "draft" || body.type === "import" || (body.type === "save" && !editing)) {
        const owned = await client.query(`SELECT "Id" FROM "UserBooks" WHERE "UserId" = $1 AND "BookId" = $2`, [userId, bookId]);
        if (!owned.rowCount) throw new MemoError(403, "내 책장에 담긴 책에 메모를 저장할 수 있어요.");
      }
      let draft = state.draft;
      if (body.type === "draft") draft = validateMemo(body.memo, book.totalPages, true);
      else if (body.type === "save") {
        const memo = validateMemo(body.memo, book.totalPages);
        if (editing) {
          const updated = await client.query(`UPDATE "PrivateBookMemos" SET "Content" = $4, "Page" = $5, "UpdatedAt" = now()
            WHERE "UserId" = $1 AND "BookId" = $2 AND "Id"::text = $3 RETURNING "Id"`, [userId, bookId, memo.id, memo.content, memo.page]);
          if (!updated.rowCount) throw new MemoError(404, "수정할 메모를 찾을 수 없어요.");
        } else await this.insert(client, userId, bookId, memo);
        if (!editing || draft?.id === memo.id) draft = null;
      } else if (body.type === "delete" && typeof body.id === "string") {
        const removed = await client.query(`DELETE FROM "PrivateBookMemos" WHERE "UserId" = $1 AND "BookId" = $2 AND "Id"::text = $3 RETURNING "Id"`, [userId, bookId, body.id]);
        if (!removed.rowCount) throw new MemoError(404, "삭제할 메모를 찾을 수 없어요.");
        if (draft?.id === body.id) draft = null;
      } else if (body.type === "import" && Array.isArray(body.memos) && body.memos.length <= 100) {
        for (const entry of body.memos) {
          const memo = validateMemo(entry, book.totalPages);
          await this.insert(client, userId, bookId, { ...memo, id: `browser:${memo.id}` });
        }
        if (!draft && body.draft) draft = { ...validateMemo(body.draft, book.totalPages, true), id: 'draft' };
      } else throw new MemoError(400, "메모 저장 요청을 확인해주세요.");
      await client.query(`UPDATE "PrivateBookMemoDrafts" SET "Version" = "Version" + 1, "Draft" = $3::jsonb
        WHERE "UserId" = $1 AND "BookId" = $2`, [userId, bookId, JSON.stringify(draft)]);
      // Read through this same transaction, so the response matches the committed version.
      const memos = (await client.query(`SELECT ${memoFields} FROM "PrivateBookMemos" WHERE "UserId" = $1 AND "BookId" = $2
        ORDER BY "UpdatedAt" DESC, "Id" DESC`, [userId, bookId])).rows;
      await client.query("COMMIT");
      return { version: state.version + 1, draft, memos };
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }

  async save(userId: number, bookId: number, content: string, page: number | null) {
    const clientId = randomUUID();
    const state = await this.change(userId, bookId, { type: 'save', memo: { id: clientId, content, page } }, false);
    return { ...state.memos[0], id: Number(state.memos[0].id) };
  }
  async remove(userId: number, bookId: number, memoId: number) {
    try { await this.change(userId, bookId, { type: 'delete', id: String(memoId) }, false); return true; }
    catch (error) { if (error instanceof MemoError && error.status === 404) return false; throw error; }
  }
}
