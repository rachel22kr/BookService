// 카카오 책 검색 API 응답 매핑 (GET /v3/search/book)
export interface KakaoBookResponse {
  meta?: KakaoMeta;
  documents?: KakaoBookDocument[] | null;
}

export interface KakaoMeta {
  total_count?: number;
  pageable_count?: number;
  is_end?: boolean;
}

export interface KakaoBookDocument {
  title?: string;
  authors?: string[];
  publisher?: string;
  isbn?: string;        // "ISBN10 ISBN13" 공백 구분, 둘 중 하나만 있거나 빈 문자열일 수 있음
  thumbnail?: string;
  contents?: string;    // 책 소개 (약 250자에서 문장 중간에 잘림)
}
