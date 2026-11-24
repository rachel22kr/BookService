import { RequestHandler, Router } from "express";
import { action, bindQuery } from "../../Common/Http/ModelBinding";
import { getUserId } from "../../Common/Http/Authentication";
import { errorMessage } from "../../Common/Http/Errors";
import { RECOMMENDATION_SORTS, RecommendationSort } from "../Dtos/TasteDto";
import { BOOK_GENRES } from "../../books/Genre";
import { TasteService } from "../Services/TasteService";

// api/taste  [Authorize]
export function TasteController(tasteService: TasteService, authorize: RequestHandler): Router {
  const router = Router();

  // 고정 선호 장르 선택지와 각 장르의 등록 도서 수
  router.get("/genres", authorize, action(async (_req, res) => {
    try {
      return res.status(200).json(await tasteService.getGenreOptions());
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 내 취향 요약 (선호 장르, 상위 장르, 취향 그룹)
  router.get("/me", authorize, action(async (req, res) => {
    try {
      return res.status(200).json(await tasteService.getProfile(getUserId(req)));
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 선호 장르 저장 { genres: string[] } - 전체 교체
  router.put("/me/genres", authorize, action(async (req, res) => {
    try {
      const genres = req.body && typeof req.body === "object" ? (req.body as { genres?: unknown }).genres : undefined;
      return res.status(200).json(await tasteService.setPreferredGenres(getUserId(req), genres));
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 추천 도서
  router.get("/recommendations", authorize, action(async (req, res) => {
    const { take, sort, genre } = bindQuery(req, { take: "int", sort: "string?", genre: "string?" },
      { take: 10, sort: "popular", genre: "" });
    if (genre && !BOOK_GENRES.includes(genre))
      return res.status(400).json({ message: "선택할 수 없는 장르예요." });
    if (!RECOMMENDATION_SORTS.includes(sort as RecommendationSort))
      return res.status(400).json({ message: "지원하지 않는 추천 도서 정렬 기준입니다." });
    try {
      return res.status(200).json(await tasteService.getRecommendations(getUserId(req), take, sort as RecommendationSort, genre));
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
