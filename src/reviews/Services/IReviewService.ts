import { CreateReviewDto } from "../Dtos/CreateReviewDto";
import { MyReviewDto } from "../Dtos/MyReviewDto";
import { ReactionSummaryDto, ReactionType } from "../Dtos/ReactionDto";
import { ReviewDto } from "../Dtos/ReviewDto";
import { ReviewCommentDto } from "../Dtos/ReviewCommentDto";
import { ReviewQueryDto } from "../Dtos/ReviewQueryDto";
import { UpdateReviewDto } from "../Dtos/UpdateReviewDto";

export interface IReviewService {
  // 한줄평 작성 (페이지 검증 + UserBook.CurrentPage 자동 max 갱신)
  createReview(userId: number, dto: CreateReviewDto): Promise<ReviewDto>;

  // 한줄평 수정 (작성자만, 페이지를 바꾸면 작성과 같은 검증). 한줄평이 없으면 null
  updateReview(userId: number, reviewId: number, dto: UpdateReviewDto): Promise<ReviewDto | null>;

  // 한줄평 삭제 (작성자만, 달린 반응도 함께 삭제). 한줄평이 없으면 false
  deleteReview(userId: number, reviewId: number): Promise<boolean>;

  // 현재 페이지 이하 + 가까운 페이지 순 N개 (요구사항: 5개)
  getNearbyReviews(userId: number, query: ReviewQueryDto, take: number): Promise<ReviewDto[]>;

  getSpoilerPreviews(userId: number, bookId: number): Promise<Pick<ReviewDto, "id" | "page">[]>;
  revealReview(userId: number, reviewId: number): Promise<ReviewDto | null>;
  getComments(userId: number, reviewId: number, reveal: boolean): Promise<ReviewCommentDto[] | null>;
  addComment(userId: number, reviewId: number, content: string, reveal: boolean): Promise<ReviewCommentDto | null>;
  deleteComment(userId: number, reviewId: number, commentId: number): Promise<boolean>;

  // 현재 페이지 기준 가장 가까운 한줄평 1개
  getClosestReview(userId: number, query: ReviewQueryDto): Promise<ReviewDto | null>;

  // 타임라인 - 현재 페이지 이하 모든 한줄평
  getTimeline(userId: number, query: ReviewQueryDto): Promise<ReviewDto[]>;

  // 내가 쓴 한줄평 모아보기
  getMyReviews(userId: number): Promise<MyReviewDto[]>;

  // 반응 추가/취소 (같은 요청을 반복해도 결과 동일). 한줄평이 없으면 null
  addReaction(userId: number, reviewId: number, type: ReactionType): Promise<ReactionSummaryDto | null>;
  removeReaction(userId: number, reviewId: number, type: ReactionType): Promise<ReactionSummaryDto | null>;
}
