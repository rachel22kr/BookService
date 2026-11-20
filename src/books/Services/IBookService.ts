import { BookDto } from "../Dtos/BookDto";
import { BookQueryDto } from "../Dtos/BookQueryDto";
import { BookSearchResultDto } from "../Dtos/BookSearchResultDto";

export interface BookSearchOptions {
  sort?: "latest";
  field?: "title" | "author" | "publisher";
  genres?: readonly string[];
}

export interface IBookService {
  getBookList(query: BookQueryDto): Promise<BookDto[]>;
  searchKakao(keyword: string, options?: BookSearchOptions): Promise<BookSearchResultDto[]>;
  lookupKakao(isbn13: string): Promise<BookSearchResultDto | null>;
  lookupSeoji(isbn13: string): Promise<BookSearchResultDto | null>;
  // 카카오 + 국립중앙도서관 조합 단건 조회 (책장 추가, /api/library/lookup)
  lookupByIsbn(isbn13: string): Promise<BookSearchResultDto | null>;
}
