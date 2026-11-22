// 외부 API(카카오, 국립중앙도서관) 결과 - 아직 우리 DB에 등록 안 된 책
export interface BookSearchResultDto {
  title: string;        // 책 제목
  author: string;       // 저자
  publisher: string;    // 출판사
  totalPages: number;   // 페이지 수 (한줄평 페이지 매칭용). 검색 결과·정보 없음은 0
  isbn13: string;       // ISBN-13 (중복 체크 키로 사용 가능)
  cover: string;        // 표지 이미지 URL
  category: string;     // 분류 원문 (예: "KDC 813.7"). 없으면 ""
  genre: string;        // 취향 분석용 장르 (예: "소설"). 없으면 ""
  description?: string; // 책 소개. ISBN 단건 조회(/api/library/lookup)에서만 채움. 없으면 ""
}
