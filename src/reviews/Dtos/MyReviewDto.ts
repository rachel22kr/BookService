// 내가 쓴 감상평 - 책 정보 같이 노출
export interface MyReviewDto {
  id: number;
  bookId: number;
  bookTitle: string;
  cover: string | null;
  page: number;
  content: string;
  createdAt: Date;
  likeCount: number;
  isPrivate: boolean;
  empathyCount: number;
}
