import { RequestHandler, Router } from "express";
import { AppDbContext } from "../../Data/AppDbContext";
import { getUserId } from "../../Common/Http/Authentication";
import { action } from "../../Common/Http/ModelBinding";

type Memo = { id: string; content: string; page: number | null; updatedAt?: string };
type MemoData = { memos: Memo[]; draft: Memo | null };

export function validateMemo(value: unknown, totalPages: number, draft = false): Memo {
  const memo = value as Memo;
  if (!memo || typeof memo.id !== "string" || !/^[\w-]{1,100}$/.test(memo.id)
    || typeof memo.content !== "string" || (!draft && !memo.content.trim())
    || Array.from(memo.content).length > 5000)
    throw new Error("메모는 1~5,000자로 입력해주세요.");
  if (memo.page !== null && (!Number.isSafeInteger(memo.page) || memo.page < 1
    || (totalPages > 0 && memo.page > totalPages))) throw new Error("메모 페이지를 확인해주세요.");
  return { id: memo.id, content: memo.content, page: memo.page, updatedAt: new Date().toISOString() };
}

export function PrivateMemoController(db: AppDbContext, authorize: RequestHandler): Router {
  const router = Router();
  router.use(authorize);
  router.get("/:bookId(\\d+)", action(async (req, res) => {
    const result = await db.query(`SELECT "Version" AS version, "Data" AS data FROM "PrivateMemoStates"
      WHERE "UserId" = $1 AND "BookId" = $2`, [getUserId(req), Number(req.params.bookId)]);
    const row = result.rows[0];
    return res.set("Cache-Control", "no-store").json(row ? { version: row.version, ...row.data } : { version: 0, memos: [], draft: null });
  }));
  router.put("/:bookId(\\d+)", action(async (req, res) => {
    const userId = getUserId(req), bookId = Number(req.params.bookId);
    const body = req.body;
    if (!body || !Number.isSafeInteger(body.version) || body.version < 0)
      return res.status(400).json({ message: "메모 버전을 확인해주세요." });
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const book = (await client.query(`SELECT "TotalPages" AS pages FROM "Books" WHERE "Id" = $1`, [bookId])).rows[0];
      if (!book) { await client.query("ROLLBACK"); return res.status(404).json({ message: "책을 찾을 수 없어요." }); }
      await client.query(`INSERT INTO "PrivateMemoStates" ("UserId", "BookId") VALUES ($1, $2) ON CONFLICT DO NOTHING`, [userId, bookId]);
      const state = (await client.query(`SELECT "Version" AS version, "Data" AS data FROM "PrivateMemoStates"
        WHERE "UserId" = $1 AND "BookId" = $2 FOR UPDATE`, [userId, bookId])).rows[0];
      if (state.version !== body.version) {
        await client.query("ROLLBACK");
        return res.status(409).json({ message: "다른 화면에서 메모가 변경됐어요. 입력을 복사한 뒤 최신 메모를 불러와주세요." });
      }
      const data: MemoData = state.data;
      if (body.type === "draft") data.draft = validateMemo(body.memo, book.pages, true);
      else if (body.type === "save") {
        const memo = validateMemo(body.memo, book.pages);
        data.memos = [memo, ...data.memos.filter(m => m.id !== memo.id)];
        data.draft = null;
      } else if (body.type === "delete" && typeof body.id === "string") {
        data.memos = data.memos.filter(m => m.id !== body.id);
      } else if (body.type === "import" && Array.isArray(body.memos) && body.memos.length <= 100) {
        for (const item of body.memos) {
          const memo = validateMemo(item, book.pages);
          if (!data.memos.some(m => m.id === memo.id)) data.memos.push(memo);
        }
        if (body.draft && !data.draft) data.draft = validateMemo(body.draft, book.pages, true);
      } else throw new Error("메모 저장 요청을 확인해주세요.");
      await client.query(`UPDATE "PrivateMemoStates" SET "Data" = $3::jsonb, "Version" = "Version" + 1
        WHERE "UserId" = $1 AND "BookId" = $2`, [userId, bookId, JSON.stringify(data)]);
      await client.query("COMMIT");
      return res.set("Cache-Control", "no-store").json({ version: state.version + 1, ...data });
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof Error && (error.message.startsWith("메모") || error.message.startsWith("다른")))
        return res.status(400).json({ message: error.message });
      return res.status(500).json({ message: "메모를 저장하지 못했어요. 입력을 유지했으니 다시 시도해주세요." });
    } finally { client.release(); }
  }));
  return router;
}
