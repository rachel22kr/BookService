import { BookDto } from "../Dtos/BookDto";
import { BookQueryDto } from "../Dtos/BookQueryDto";
import { BookSearchResultDto } from "../Dtos/BookSearchResultDto";

export interface BookSearchOptions {
  sort?: "latest";
  field?: "title" | "author" | "publisher";
  genres?: readonly string[];
}

export interface BookPopularity {
  shelfCount: number; // 내 책장에 담은 독자 수
  likeCount: number;  // 하트(읽고 싶은 책)를 누른 독자 수
}

export interface IBookService {
  getBookList(query: BookQueryDto): Promise<BookDto[]>;
  searchKakao(keyword: string, options?: BookSearchOptions): Promise<BookSearchResultDto[]>;
  lookupKakao(isbn13: string): Promise<BookSearchResultDto | null>;
  lookupSeoji(isbn13: string): Promise<BookSearchResultDto | null>;
  // 카카오 + 국립중앙도서관 조합 단건 조회 (책장 추가, /api/library/lookup)
  lookupByIsbn(isbn13: string): Promise<BookSearchResultDto | null>;
  // 검색 결과 정렬용: ISBN별 책장에 담은 수·하트 수 (우리 DB에 없는 책은 빠짐)
  getPopularityByIsbns(isbns: readonly string[]): Promise<Record<string, BookPopularity>>;
}
