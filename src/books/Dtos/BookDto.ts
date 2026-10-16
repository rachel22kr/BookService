export interface BookDto {
  id: number;           // 책 고유 ID
  title: string;        // 책 제목
  author: string;       // 저자 이름
  totalPages: number;   // 전체 페이지 수
  createdAt: Date;      // 등록 날짜 (응답 시 포함)
}
