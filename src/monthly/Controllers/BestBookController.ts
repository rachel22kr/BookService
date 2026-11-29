import { Router } from "express";
import { action, bindQuery } from "../../Common/Http/ModelBinding";
import { ExternalServiceError, errorMessage } from "../../Common/Http/Errors";
import { BOOK_GENRES } from "../../books/Genre";
import { BEST_TABS, BestBookService, BestTab } from "../Services/BestBookService";

export function BestBookController(service: BestBookService): Router {
  const router = Router();
  router.get("/", action(async (req, res) => {
    const { tab, genre } = bindQuery(req, { tab: "string?", genre: "string?" }, { tab: "monthly", genre: "" });
    if (!BEST_TABS.includes(tab as BestTab) || (genre && (tab !== "genre" || !BOOK_GENRES.includes(genre)))) {
      return res.status(400).json({ message: "베스트 탭 또는 장르를 확인해주세요." });
    }
    try {
      return res.json(await service.get(tab as BestTab, genre));
    } catch (error) {
      return res.status(error instanceof ExternalServiceError ? error.status : 503).json({ message: errorMessage(error) });
    }
  }));
  return router;
}
