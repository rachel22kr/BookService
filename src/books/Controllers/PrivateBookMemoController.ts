import { RequestHandler, Router } from "express";
import { getUserId } from "../../Common/Http/Authentication";
import { action, bindBody, ModelBindingError } from "../../Common/Http/ModelBinding";
import { MemoError, PrivateBookMemoService } from "../Services/PrivateBookMemoService";

function positiveId(value: string, field: string): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647)
    throw new ModelBindingError({ [field]: ["유효한 ID를 입력해주세요."] });
  return id;
}
export function PrivateBookMemoController(service: PrivateBookMemoService, authorize: RequestHandler): Router {
  const router = Router();
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); }, authorize);
  const run = (handler: Parameters<typeof action>[0]) => action(async (req, res) => {
    try { return await handler(req, res); }
    catch (error) {
      if (error instanceof MemoError) return res.status(error.status).json({ message: error.message });
      if (error instanceof ModelBindingError) throw error;
      return res.status(500).json({ message: "메모를 처리하지 못했어요. 입력을 유지했으니 다시 시도해주세요." });
    }
  });
  router.get("/", run(async (req, res) => res.json(await service.all(getUserId(req)))));
  router.get("/:bookId(\\d+)/state", run(async (req, res) => res.json(await service.state(getUserId(req), positiveId(req.params.bookId, 'bookId')))));
  router.get("/:bookId(\\d+)", run(async (req, res) => res.json(await service.list(getUserId(req), positiveId(req.params.bookId, 'bookId')))));
  router.put("/:bookId(\\d+)", run(async (req, res) => res.json(await service.change(getUserId(req), positiveId(req.params.bookId, 'bookId'), req.body))));
  router.post("/:bookId(\\d+)", run(async (req, res) => {
    const { content, page } = bindBody(req, { content: "string", page: "int?" }, { content: "", page: null as number | null });
    return res.status(201).json(await service.save(getUserId(req), positiveId(req.params.bookId, 'bookId'), content, page));
  }));
  router.delete("/:bookId(\\d+)/:memoId(\\d+)", run(async (req, res) => {
    if (!await service.remove(getUserId(req), positiveId(req.params.bookId, 'bookId'), positiveId(req.params.memoId, 'memoId'))) return res.status(404).end();
    return res.status(204).end();
  }));
  return router;
}
