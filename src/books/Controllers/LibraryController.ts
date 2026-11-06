import { Router } from "express";
import { action, bindQuery } from "../../Common/Http/ModelBinding";
import { ExternalServiceError, errorMessage } from "../../Common/Http/Errors";
import { isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { BookQueryDto, BookQueryDtoDefaults, BookQueryDtoSchema } from "../Dtos/BookQueryDto";
import { IBookService } from "../Services/IBookService";

// api/library
export function LibraryController(bookService: IBookService): Router {
  const router = Router();

  // 책 목록 조회 API (우리 DB 기준, 쿼리스트링으로 검색어 받음)
  router.get("/", action(async (req, res) => {
    const query = bindQuery<BookQueryDto>(req, BookQueryDtoSchema, BookQueryDtoDefaults);
    try {
      const result = await bookService.getBookList(query);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 카카오 외부 검색 API (DB에 없는 책 찾을 때, 페이지 수 X)
  router.get("/search", action(async (req, res) => {
    const { keyword } = bindQuery<{ keyword: string }>(req, { keyword: "string" }, { keyword: "" });
    if (isNullOrWhiteSpace(keyword))
      return res.status(400).json({ message: "검색어를 입력해주세요." });

    try {
      const result = await bookService.searchKakao(keyword);
      return res.status(200).json(result);
    } catch (ex) {
      if (ex instanceof ExternalServiceError)
        return res.status(ex.status).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // ISBN13 단건 조회 (카카오 + 국립중앙도서관 페이지 수·장르)
  router.get("/lookup", action(async (req, res) => {
    const { isbn } = bindQuery<{ isbn: string }>(req, { isbn: "string" }, { isbn: "" });
    if (isNullOrWhiteSpace(isbn))
      return res.status(400).json({ message: "ISBN을 입력해주세요." });

    try {
      const result = await bookService.lookupByIsbn(isbn.trim());
      if (result === null)
        return res.status(404).json({ message: "해당 책 정보를 찾을 수 없습니다." });
      return res.status(200).json(result);
    } catch (ex) {
      if (ex instanceof ExternalServiceError)
        return res.status(ex.status).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
