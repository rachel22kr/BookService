import { RequestHandler, Router } from "express";
import { getUserId } from "../../Common/Http/Authentication";
import { ForbiddenError, BadHttpRequestError, errorMessage } from "../../Common/Http/Errors";
import { action, bindBody } from "../../Common/Http/ModelBinding";
import { BookRatingService } from "../Services/BookRatingService";

export function BookRatingController(service: BookRatingService, authorize: RequestHandler): Router {
  const router = Router();

  router.get("/", action(async (req, res) => {
    if (typeof req.query.isbn !== "string" || req.query.isbn.length > 1500)
      return res.status(400).json({ message: "조회할 ISBN을 확인해주세요." });
    const isbns = [...new Set(req.query.isbn.split(",").map(isbn => isbn.trim()).filter(Boolean))];
    if (isbns.length > 50) return res.status(400).json({ message: "별점은 한 번에 최대 50권까지 조회할 수 있어요." });
    return res.json(await service.getByIsbns(isbns));
  }));

  router.get("/:bookId(\\d+)", action(async (req, res) => {
    const rating = await service.getByBookId(Number(req.params.bookId), req.user ? getUserId(req) : null);
    return res.set("Cache-Control", "no-store").json(rating);
  }));

  router.put("/:bookId(\\d+)", authorize, action(async (req, res) => {
    const { halfStars } = bindBody(req, { halfStars: "int" }, { halfStars: 0 });
    try {
      const rating = await service.save(Number(req.params.bookId), getUserId(req), halfStars);
      return res.json(rating);
    } catch (error) {
      if (error instanceof ForbiddenError) return res.status(403).json({ message: errorMessage(error) });
      if (error instanceof BadHttpRequestError) return res.status(400).json({ message: errorMessage(error) });
      throw error;
    }
  }));

  router.delete("/:bookId(\\d+)", authorize, action(async (req, res) => {
    return res.json(await service.remove(Number(req.params.bookId), getUserId(req)));
  }));

  return router;
}
