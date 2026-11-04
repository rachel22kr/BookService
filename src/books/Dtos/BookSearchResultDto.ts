// 외부 API(알라딘) 검색 결과 - 아직 우리 DB에 등록 안 된 책
export interface BookSearchResultDto {
  title: string;        // 책 제목
  author: string;       // 저자
  publisher: string;    // 출판사
  totalPages: number;   // 페이지 수 (한줄평 페이지 매칭용)
  isbn13: string;       // ISBN-13 (중복 체크 키로 사용 가능)
  cover: string;        // 표지 이미지 URL
  category: string;     // 알라딘 카테고리 (카카오 결과는 "")
}
