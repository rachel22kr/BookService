export interface CreateBookDto {
  title: string;        // 책 제목 (필수)
  author: string;       // 저자 이름 (필수)
  totalPages: number;   // 전체 페이지 수 (유효성 검사 기준)
}
