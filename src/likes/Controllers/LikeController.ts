import { RequestHandler, Router } from "express";
import { action, bindBody } from "../../Common/Http/ModelBinding";
import { getUserId } from "../../Common/Http/Authentication";
import { ExternalServiceError, errorMessage } from "../../Common/Http/Errors";
import { LikeBookDto, LikeBookDtoDefaults, LikeBookDtoSchema } from "../Dtos/LikeBookDto";
import { ILikeService } from "../Services/ILikeService";

// api/likes  [Authorize]  읽고 싶은 책(책 좋아요)
export function LikeController(likeService: ILikeService, authorize: RequestHandler): Router {
  const router = Router();

  router.get("/", authorize, action(async (req, res) => {
    try {
      const userId = getUserId(req);
      const result = await likeService.getLikedBooks(userId);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.post("/", authorize, action(async (req, res) => {
    const dto = bindBody<LikeBookDto>(req, LikeBookDtoSchema, LikeBookDtoDefaults);
    try {
      const userId = getUserId(req);
      const result = await likeService.likeBook(userId, dto);
      return res.status(200).json(result);
    } catch (ex) {
      // DB에 없는 책은 알라딘 단건 조회가 필요하므로 그 실패를 그대로 전달
      if (ex instanceof ExternalServiceError)
        return res.status(ex.status).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // {bookId:int}
  router.delete("/:bookId(\\d+)", authorize, action(async (req, res) => {
    try {
      const userId = getUserId(req);
      await likeService.unlikeBook(userId, Number(req.params.bookId));
      return res.status(204).end();
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
