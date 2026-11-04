import { RequestHandler, Router } from "express";
import { action, bindBody } from "../../Common/Http/ModelBinding";
import { getUserId } from "../../Common/Http/Authentication";
import { ExternalServiceError, errorMessage } from "../../Common/Http/Errors";
import { AddMyBookDto, AddMyBookDtoDefaults, AddMyBookDtoSchema } from "../Dtos/AddMyBookDto";
import { UpdatePageDto, UpdatePageDtoDefaults, UpdatePageDtoSchema } from "../Dtos/UpdatePageDto";
import { IMyBookService } from "../Services/IMyBookService";

// api/mybooks  [Authorize]
export function MyBookController(myBookService: IMyBookService, authorize: RequestHandler): Router {
  const router = Router();

  router.get("/", authorize, action(async (req, res) => {
    try {
      const userId = getUserId(req);
      const result = await myBookService.getMyBooks(userId);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.post("/", authorize, action(async (req, res) => {
    const dto = bindBody<AddMyBookDto>(req, AddMyBookDtoSchema, AddMyBookDtoDefaults);
    try {
      const userId = getUserId(req);
      const result = await myBookService.addBook(userId, dto);
      return res.status(200).json(result);
    } catch (ex) {
      // 책장 추가 시 알라딘 단건 조회 실패
      if (ex instanceof ExternalServiceError)
        return res.status(ex.status).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // {bookId:int}
  router.delete("/:bookId(-?\\d+)", authorize, action(async (req, res) => {
    try {
      const userId = getUserId(req);
      await myBookService.removeBook(userId, Number(req.params.bookId));
      return res.status(204).end();
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.patch("/:bookId(-?\\d+)/page", authorize, action(async (req, res) => {
    const dto = bindBody<UpdatePageDto>(req, UpdatePageDtoSchema, UpdatePageDtoDefaults);
    try {
      const userId = getUserId(req);
      const result = await myBookService.updatePage(userId, Number(req.params.bookId), dto);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
