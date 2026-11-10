import { Schema } from "../../Common/Http/ModelBinding";

// 도서 직접 등록 요청 (검색에 나오지 않는 책)
export interface RegisterBookDto {
  title: string;              // 제목 (필수)
  author: string;             // 저자 (필수)
  totalPages: number;         // 전체 페이지 수 (필수, 1 이상)
  isbn13: string;             // ISBN13 (필수, 하이픈·공백 허용)
  publisher: string | null;   // 출판사 (선택)
  cover: string | null;       // 표지 이미지 주소 (선택, https만)
  genre: string | null;       // 장르 (선택, 정해진 목록 중 하나)
}

export const RegisterBookDtoSchema: Schema = {
  title: "string",
  author: "string",
  totalPages: "int",
  isbn13: "string",
  publisher: "string?",
  cover: "string?",
  genre: "string?",
};

export const RegisterBookDtoDefaults: RegisterBookDto = {
  title: "",
  author: "",
  totalPages: 0,
  isbn13: "",
  publisher: null,
  cover: null,
  genre: null,
};

// 등록 결과
// - manual: 입력한 정보로 새로 등록
// - external: 외부 도서 API에 있는 ISBN이라 입력값 대신 공식 정보로 등록
// - existing: 이미 DB에 있는 책 (아무것도 바꾸지 않음)
export type RegisterBookSource = "manual" | "external" | "existing";

export interface RegisteredBookDto {
  bookId: number;
  title: string;
  author: string;
  publisher: string | null;
  totalPages: number;
  isbn13: string;
  cover: string | null;
  genre: string | null;
  source: RegisterBookSource;
}
