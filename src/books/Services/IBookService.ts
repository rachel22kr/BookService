import { BookDto } from "../Dtos/BookDto";
import { BookQueryDto } from "../Dtos/BookQueryDto";
import { BookSearchResultDto } from "../Dtos/BookSearchResultDto";

export interface IBookService {
  getBookList(query: BookQueryDto): Promise<BookDto[]>;
  searchKakao(keyword: string): Promise<BookSearchResultDto[]>;
  lookupKakao(isbn13: string): Promise<BookSearchResultDto | null>;
  searchAladin(keyword: string): Promise<BookSearchResultDto[]>;
  lookupAladin(isbn13: string): Promise<BookSearchResultDto | null>;
}
