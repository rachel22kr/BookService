import { CreateReviewDto } from "../Dtos/CreateReviewDto";
import { MyReviewDto } from "../Dtos/MyReviewDto";
import { ReviewDto } from "../Dtos/ReviewDto";
import { ReviewQueryDto } from "../Dtos/ReviewQueryDto";

export interface IReviewService {
  // 한줄평 작성 (페이지 검증 + UserBook.CurrentPage 자동 max 갱신)
  createReview(userId: number, dto: CreateReviewDto): Promise<ReviewDto>;

  // 현재 페이지 이하 + 가까운 페이지 순 N개 (요구사항: 5개)
  getNearbyReviews(query: ReviewQueryDto, take: number): Promise<ReviewDto[]>;

  // 현재 페이지 기준 가장 가까운 한줄평 1개
  getClosestReview(query: ReviewQueryDto): Promise<ReviewDto | null>;

  // 타임라인 - 현재 페이지 이하 모든 한줄평
  getTimeline(query: ReviewQueryDto): Promise<ReviewDto[]>;

  // 내가 쓴 한줄평 모아보기
  getMyReviews(userId: number): Promise<MyReviewDto[]>;
}
