import { RequestHandler, Router } from "express";
import { action, bindBody, bindQuery } from "../../Common/Http/ModelBinding";
import { getUserId } from "../../Common/Http/Authentication";
import { errorMessage } from "../../Common/Http/Errors";
import { CreateReviewDto, CreateReviewDtoDefaults, CreateReviewDtoSchema } from "../Dtos/CreateReviewDto";
import { ReviewQueryDto, ReviewQueryDtoDefaults, ReviewQueryDtoSchema } from "../Dtos/ReviewQueryDto";
import { IReviewService } from "../Services/IReviewService";

// api/review  [Authorize]
export function ReviewController(reviewService: IReviewService, authorize: RequestHandler): Router {
  const router = Router();

  // 한줄평 작성
  router.post("/", authorize, action(async (req, res) => {
    const dto = bindBody<CreateReviewDto>(req, CreateReviewDtoSchema, CreateReviewDtoDefaults);
    try {
      const userId = getUserId(req);
      const result = await reviewService.createReview(userId, dto);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 현재 페이지 이하 + 가까운 순 5개 (요구사항 핵심)
  router.get("/near", authorize, action(async (req, res) => {
    const query = bindQuery<ReviewQueryDto>(req, ReviewQueryDtoSchema, ReviewQueryDtoDefaults);
    const { take } = bindQuery<{ take: number }>(req, { take: "int" }, { take: 5 });
    try {
      const result = await reviewService.getNearbyReviews(query, take);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.get("/closest", authorize, action(async (req, res) => {
    const query = bindQuery<ReviewQueryDto>(req, ReviewQueryDtoSchema, ReviewQueryDtoDefaults);
    try {
      const result = await reviewService.getClosestReview(query);
      if (result === null)
        return res.status(404).json({ message: "현재 페이지까지 작성된 한줄평이 없습니다." });
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.get("/timeline", authorize, action(async (req, res) => {
    const query = bindQuery<ReviewQueryDto>(req, ReviewQueryDtoSchema, ReviewQueryDtoDefaults);
    try {
      const result = await reviewService.getTimeline(query);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 내가 쓴 한줄평 모아보기
  router.get("/mine", authorize, action(async (req, res) => {
    try {
      const userId = getUserId(req);
      const result = await reviewService.getMyReviews(userId);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
