import { RequestHandler, Router } from "express";
import { getUserId } from "../../Common/Http/Authentication";
import { action, bindBody, ModelBindingError } from "../../Common/Http/ModelBinding";
import { PrivateBookMemoService } from "../Services/PrivateBookMemoService";

function positiveId(value: string, field: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647)
    throw new ModelBindingError({ [field]: ["유효한 ID를 입력해주세요."] });
  return id;
}

export function PrivateBookMemoController(service: PrivateBookMemoService, authorize: RequestHandler): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  }, authorize);

  router.get("/:bookId(\\d+)", action(async (req, res) => {
    const bookId = positiveId(req.params.bookId, "bookId");
    return res.json(await service.list(getUserId(req), bookId));
  }));

  router.post("/:bookId(\\d+)", action(async (req, res) => {
    const bookId = positiveId(req.params.bookId, "bookId");
    const { content, page } = bindBody(req, { content: "string", page: "int?" }, { content: "", page: null as number | null });
    if (page !== null && page < 1)
      throw new ModelBindingError({ page: ["페이지는 1 이상이어야 합니다."] });

    const memo = await service.save(getUserId(req), bookId, content, page);
    if (!memo) return res.status(403).json({ message: "내 책장에 담긴 책에 메모를 저장할 수 있어요." });
    return res.status(201).json(memo);
  }));

  router.delete("/:bookId(\\d+)/:memoId(\\d+)", action(async (req, res) => {
    const bookId = positiveId(req.params.bookId, "bookId");
    const memoId = positiveId(req.params.memoId, "memoId");
    if (!(await service.remove(getUserId(req), bookId, memoId))) return res.status(404).end();
    return res.status(204).end();
  }));

  return router;
}
