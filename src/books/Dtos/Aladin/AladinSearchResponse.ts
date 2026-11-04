// 알라딘 ItemSearch API 응답 매핑 (output=js)
export interface AladinSearchResponse {
  totalResults?: number;
  errorCode?: number;        // 오류 시에만 (예: 잘못된 TTBKey)
  errorMessage?: string;
  item?: AladinItem[] | null;
}

export interface AladinItem {
  title?: string;
  author?: string;
  publisher?: string;
  isbn13?: string;
  cover?: string;
  categoryName?: string;     // 예: "국내도서>소설/시/희곡>한국소설"
  subInfo?: AladinSubInfo | null;
}

export interface AladinSubInfo {
  itemPage?: number;
}
