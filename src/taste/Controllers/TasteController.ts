import { RequestHandler, Router } from "express";
import { action, bindQuery } from "../../Common/Http/ModelBinding";
import { getUserId } from "../../Common/Http/Authentication";
import { errorMessage } from "../../Common/Http/Errors";
import { TasteService } from "../Services/TasteService";

// api/taste  [Authorize]
export function TasteController(tasteService: TasteService, authorize: RequestHandler): Router {
  const router = Router();

  // 선호 장르 선택지 (우리 DB에 등록된 책의 장르, 책 많은 순)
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
    const { take } = bindQuery<{ take: number }>(req, { take: "int" }, { take: 10 });
    try {
      return res.status(200).json(await tasteService.getRecommendations(getUserId(req), take));
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
