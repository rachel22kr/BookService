import { RequestHandler, Router } from "express";
import { action, bindBody, bindQuery } from "../../Common/Http/ModelBinding";
import { getUserId } from "../../Common/Http/Authentication";
import { ForbiddenError, errorMessage } from "../../Common/Http/Errors";
import { isReactionType } from "../Dtos/ReactionDto";
import { CreateReviewDto, CreateReviewDtoDefaults, CreateReviewDtoSchema } from "../Dtos/CreateReviewDto";
import { ReviewQueryDto, ReviewQueryDtoDefaults, ReviewQueryDtoSchema } from "../Dtos/ReviewQueryDto";
import { UpdateReviewDto, UpdateReviewDtoDefaults, UpdateReviewDtoSchema } from "../Dtos/UpdateReviewDto";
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

  // 한줄평 수정 (작성자만): 페이지·내용
  router.patch("/:reviewId(\\d+)", authorize, action(async (req, res) => {
    const dto = bindBody<UpdateReviewDto>(req, UpdateReviewDtoSchema, UpdateReviewDtoDefaults);
    try {
      const result = await reviewService.updateReview(getUserId(req), Number(req.params.reviewId), dto);
      if (result === null)
        return res.status(404).json({ message: "한줄평을 찾을 수 없습니다." });
      return res.status(200).json(result);
    } catch (ex) {
      if (ex instanceof ForbiddenError)
        return res.status(403).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 한줄평 삭제 (작성자만)
  router.delete("/:reviewId(\\d+)", authorize, action(async (req, res) => {
    try {
      const deleted = await reviewService.deleteReview(getUserId(req), Number(req.params.reviewId));
      if (!deleted)
        return res.status(404).json({ message: "한줄평을 찾을 수 없습니다." });
      return res.status(204).end();
    } catch (ex) {
      if (ex instanceof ForbiddenError)
        return res.status(403).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  // 현재 페이지 이하 + 가까운 순 5개 (요구사항 핵심)
  router.get("/near", authorize, action(async (req, res) => {
    const query = bindQuery<ReviewQueryDto>(req, ReviewQueryDtoSchema, ReviewQueryDtoDefaults);
    const { take } = bindQuery<{ take: number }>(req, { take: "int" }, { take: 5 });
    try {
      const result = await reviewService.getNearbyReviews(getUserId(req), query, take);
      return res.status(200).json(result);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.get("/spoilers", authorize, action(async (req, res) => {
    const { bookId } = bindQuery<{ bookId: number }>(req, { bookId: "int" }, { bookId: 0 });
    if (bookId < 1) return res.status(400).json({ message: "책을 선택해주세요." });
    try {
      return res.json(await reviewService.getSpoilerPreviews(getUserId(req), bookId));
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.post("/:reviewId(\\d+)/reveal", authorize, action(async (req, res) => {
    if (req.body?.confirmed !== true)
      return res.status(400).json({ message: "스포일러 열람을 확인해주세요." });
    try {
      const review = await reviewService.revealReview(getUserId(req), Number(req.params.reviewId));
      if (!review) return res.status(404).json({ message: "한줄평을 찾을 수 없습니다." });
      return res.set("Cache-Control", "no-store").json(review);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.get("/:reviewId(\\d+)/comments", authorize, action(async (req, res) => {
    const comments = await reviewService.getComments(getUserId(req), Number(req.params.reviewId), req.query.reveal === "true");
    if (comments === null) return res.status(404).json({ message: "볼 수 있는 한줄평을 찾을 수 없습니다." });
    return res.set("Cache-Control", "no-store").json(comments);
  }));

  router.post("/:reviewId(\\d+)/comments", authorize, action(async (req, res) => {
    const { content } = bindBody(req, { content: "string" }, { content: "" });
    try {
      const comment = await reviewService.addComment(getUserId(req), Number(req.params.reviewId), content, req.query.reveal === "true");
      if (!comment) return res.status(404).json({ message: "댓글을 남길 수 있는 한줄평을 찾을 수 없습니다." });
      return res.status(201).json(comment);
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.delete("/:reviewId(\\d+)/comments/:commentId(\\d+)", authorize, action(async (req, res) => {
    const deleted = await reviewService.deleteComment(getUserId(req), Number(req.params.reviewId), Number(req.params.commentId));
    if (!deleted) return res.status(404).json({ message: "삭제할 수 있는 댓글을 찾을 수 없습니다." });
    return res.status(204).end();
  }));

  router.get("/closest", authorize, action(async (req, res) => {
    const query = bindQuery<ReviewQueryDto>(req, ReviewQueryDtoSchema, ReviewQueryDtoDefaults);
    try {
      const result = await reviewService.getClosestReview(getUserId(req), query);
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
      const result = await reviewService.getTimeline(getUserId(req), query);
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

  // 반응 추가(PUT)/취소(DELETE): type은 like(좋아요) 또는 empathy(공감)
  // 같은 요청을 반복해도 결과가 같으므로, 프론트는 토글 상태에 맞춰 PUT/DELETE만 보내면 됨
  for (const method of ["put", "delete"] as const) {
    router[method]("/:reviewId(\\d+)/reactions/:type", authorize, action(async (req, res) => {
      const { type } = req.params;
      if (!isReactionType(type))
        return res.status(400).json({ message: "반응 종류는 like 또는 empathy만 가능합니다." });

      try {
        const userId = getUserId(req);
        const reviewId = Number(req.params.reviewId);
        const result = method === "put"
          ? await reviewService.addReaction(userId, reviewId, type)
          : await reviewService.removeReaction(userId, reviewId, type);
        if (result === null)
          return res.status(404).json({ message: "한줄평을 찾을 수 없습니다." });
        return res.status(200).json(result);
      } catch (ex) {
        return res.status(400).json({ message: errorMessage(ex) });
      }
    }));
  }

  return router;
}
