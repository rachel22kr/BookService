// 국립중앙도서관 ISBN 서지정보 API 응답 매핑 (GET https://www.nl.go.kr/seoji/SearchApi.do, result_style=json)
// 공식 가이드: https://www.nl.go.kr/NL/contents/N31101030500.do
// 숫자 필드도 문자열로 올 수 있어 string | number로 받음
export interface SeojiResponse {
  PAGE_NO?: string | number;
  TOTAL_COUNT?: string | number;
  docs?: SeojiDoc[] | null;
  // 오류 응답 (가이드의 오류 코드: 010 키 없음, 011 키 오류, 012 필수값 없음, 013 페이지 크기 초과, 000 시스템 오류)
  ERR_CODE?: string;
  ERR_MESSAGE?: string;
  RESULT?: string;
}

export interface SeojiDoc {
  TITLE?: string;
  AUTHOR?: string;
  PUBLISHER?: string;
  EA_ISBN?: string;     // ISBN13
  PAGE?: string;        // 예: "304", "304 p."
  KDC?: string;         // 한국십진분류, 예: "813.7"
  EA_ADD_CODE?: string; // ISBN 부가기호 5자리, 예: "03810" (뒤 3자리가 내용분류)
  SUBJECT?: string;     // KDC 대분류 한 자리, 예: "8"
  TITLE_URL?: string;   // 표지 이미지 URL
}
