import { RequestHandler, Router } from "express";
import { AppDbContext } from "../../Data/AppDbContext";
import { getUserId } from "../../Common/Http/Authentication";
import { action } from "../../Common/Http/ModelBinding";
import { BadHttpRequestError, ForbiddenError, InvalidOperationError } from "../../Common/Http/Errors";
import { ReviewService } from "../Services/ReviewService";
import { BookRatingService } from "../../books/Services/BookRatingService";

// A single transaction and a persisted request key cover lost responses and retries.
export function ReviewSubmissionController(db: AppDbContext, authorize: RequestHandler): Router {
  const router = Router();
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.post("/", authorize, action(async (req, res) => {
    const body = req.body;
    if (!body || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.requestId)
      || !Number.isSafeInteger(body.bookId) || body.bookId < 1 || body.bookId > 2147483647
      || typeof body.content !== "string" || body.content.length > 1000
      || (body.content.trim() && (!Number.isSafeInteger(body.page) || body.page < 1))
      || (body.halfStars != null && (!Number.isInteger(body.halfStars) || body.halfStars < 1 || body.halfStars > 10))
      || (!body.content.trim() && body.halfStars == null))
      return res.status(400).json({ message: "한줄평 또는 별점을 입력하고 페이지와 점수를 확인해주세요." });
    const userId = getUserId(req);
    const payload = { bookId: body.bookId, content: body.content.trim(), page: body.content.trim() ? body.page : null, halfStars: body.halfStars ?? null };
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      // Serializes submissions by account; another account cannot reuse its receipt.
      await client.query(`SELECT "Id" FROM "Users" WHERE "Id" = $1 FOR UPDATE`, [userId]);
      const previous = (await client.query(`SELECT "Payload" AS payload, "Result" AS result FROM "ReviewSubmissions"
        WHERE "UserId" = $1 AND "RequestId" = $2`, [userId, body.requestId])).rows[0];
      if (previous) {
        await client.query("ROLLBACK");
        if (Object.entries(payload).some(([key, value]) => previous.payload[key] !== value))
          return res.status(409).json({ message: "등록 요청이 변경됐어요. 다시 등록해주세요." });
        return res.json(previous.result);
      }
      await client.query(`SELECT "Id" FROM "UserBooks" WHERE "UserId" = $1 AND "BookId" = $2 FOR UPDATE`, [userId, body.bookId]);
      const review = payload.content ? await new ReviewService(client).createReview(userId,
        { bookId: body.bookId, content: payload.content, page: body.page, isPrivate: false }) : null;
      const ratings = new BookRatingService(client);
      const rating = payload.halfStars !== null ? await ratings.save(body.bookId, userId, payload.halfStars) : await ratings.getByBookId(body.bookId, userId);
      const result = { review, rating };
      await client.query(`INSERT INTO "ReviewSubmissions" ("UserId", "RequestId", "Payload", "Result") VALUES ($1, $2, $3::jsonb, $4::jsonb)`,
        [userId, body.requestId, JSON.stringify(payload), JSON.stringify(result)]);
      await client.query("COMMIT");
      return res.json(result);
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof BadHttpRequestError || error instanceof InvalidOperationError || error instanceof ForbiddenError)
        return res.status(error instanceof ForbiddenError ? 403 : 400).json({ message: error.message });
      return res.status(500).json({ message: "등록하지 못했어요. 입력을 유지했으니 다시 시도해주세요." });
    } finally { client.release(); }
  }));
  return router;
}
