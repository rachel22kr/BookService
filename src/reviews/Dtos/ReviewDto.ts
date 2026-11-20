import { ReactionType } from "./ReactionDto";

export interface ReviewDto {
  id: number;           // 한줄평 고유 ID
  bookId: number;       // 책 ID
  writerId: number;     // 작성자 ID
  writerName: string;   // 작성자 이름
  page: number;         // 작성 페이지
  content: string;      // 한줄평 내용
  createdAt: Date;      // 작성 시각
  likeCount: number;    // 좋아요 수
  isPrivate: boolean;
  empathyCount: number; // 공감 수
  myReactions: ReactionType[];  // 조회한 사용자가 누른 반응
}
