export interface Review {
  id: number;                // 기본 키
  bookId: number;            // 어떤 책에 대한 한줄평인지 (Book FK)
  writerId: number;          // 작성자 (User FK)
  page: number;              // 한줄평이 작성된 페이지
  content: string;           // 한줄평 내용
  createdAt: Date;           // 작성 시각
  likeCount: number;         // 좋아요 수 (ReviewReactions 집계)
  empathyCount: number;      // 공감 수 (ReviewReactions 집계)
}
