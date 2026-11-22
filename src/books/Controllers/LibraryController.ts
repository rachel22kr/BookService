import { Router } from "express";
import { action, bindQuery } from "../../Common/Http/ModelBinding";
import { ExternalServiceError, errorMessage } from "../../Common/Http/Errors";
import { isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { BookQueryDto, BookQueryDtoDefaults, BookQueryDtoSchema } from "../Dtos/BookQueryDto";
import { IBookService } from "../Services/IBookService";
import { BOOK_GENRES } from "../Genre";
import { findBrowseGenre } from "../BrowseGenres";
import { GenreBrowseService } from "../Services/GenreBrowseService";

// api/library
export function LibraryController(bookService: IBookService, genreBrowseService?: GenreBrowseService): Router {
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
    const { keyword, field, genre, sort } = bindQuery(req, { keyword: "string", field: "string?", genre: "string?", sort: "string?" },
      { keyword: "", field: "title", genre: "", sort: "" });
    if (isNullOrWhiteSpace(keyword))
      return res.status(400).json({ message: "검색어를 입력해주세요." });
    if (field !== "title" && field !== "author" && field !== "publisher")
      return res.status(400).json({ message: "검색 기준은 제목, 저자, 출판사 중에서 선택해주세요." });
    const genres = [...new Set(genre.split(",").map(value => value.trim()).filter(Boolean))];
    if (genres.some(value => !BOOK_GENRES.includes(value)))
      return res.status(400).json({ message: "선택할 수 없는 장르가 포함되어 있어요." });

    try {
      const result = await bookService.searchKakao(keyword.trim(), { field, genres, ...(sort === "latest" && { sort }) });
      return res.status(200).json(result);
    } catch (ex) {
      if (ex instanceof ExternalServiceError)
        return res.status(ex.status).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 국내도서/해외도서 → 장르별 인기 도서 (도서관 정보나루)
  router.get("/browse", action(async (req, res) => {
    const { region, genre } = bindQuery(req, { region: "string", genre: "string" }, { region: "", genre: "" });
    if (region !== "domestic" && region !== "foreign")
      return res.status(400).json({ message: "국내도서 또는 해외도서를 선택해주세요." });
    const selected = findBrowseGenre(genre.trim());
    if (!selected || (selected.domesticOnly && region === "foreign"))
      return res.status(400).json({ message: "선택할 수 없는 장르예요." });
    if (!genreBrowseService)
      return res.status(503).json({ message: "장르별 도서 보기를 사용할 수 없어요." });

    try {
      const result = await genreBrowseService.popularBooks(selected, region);
      return res.status(200).json(result);
    } catch (ex) {
      if (ex instanceof ExternalServiceError)
        return res.status(ex.status).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 검색 결과 정렬용: ISBN별 책장에 담은 수·하트 수 (쉼표로 최대 50권)
  router.get("/popularity", action(async (req, res) => {
    if (typeof req.query.isbn !== "string" || req.query.isbn.length > 1500)
      return res.status(400).json({ message: "조회할 ISBN을 확인해주세요." });
    const isbns = [...new Set(req.query.isbn.split(",").map(isbn => isbn.trim()).filter(Boolean))];
    if (isbns.length > 50) return res.status(400).json({ message: "한 번에 최대 50권까지 조회할 수 있어요." });
    return res.status(200).json(await bookService.getPopularityByIsbns(isbns));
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
