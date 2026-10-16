export interface ReviewDto {
  id: number;           // 한줄평 고유 ID
  bookId: number;       // 책 ID
  writerId: number;     // 작성자 ID
  page: number;         // 작성 페이지
  content: string;      // 한줄평 내용
  createdAt: Date;      // 작성 시각
}
