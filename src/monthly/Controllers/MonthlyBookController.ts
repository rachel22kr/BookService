import { Router } from "express";
import { action } from "../../Common/Http/ModelBinding";
import { ExternalServiceError, errorMessage } from "../../Common/Http/Errors";
import { MonthlyBookService } from "../Services/MonthlyBookService";

// api/monthly (로그인 없이 볼 수 있음)
export function MonthlyBookController(monthlyBookService: MonthlyBookService): Router {
  const router = Router();

  // 지난달 인기 대출 도서 순위
  router.get("/", action(async (_req, res) => {
    try {
      return res.status(200).json(await monthlyBookService.getLatest());
    } catch (ex) {
      if (ex instanceof ExternalServiceError)
        return res.status(ex.status).json({ message: ex.message });
      return res.status(503).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
