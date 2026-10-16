import { BookDto } from "../Dtos/BookDto";
import { BookQueryDto } from "../Dtos/BookQueryDto";
import { BookSearchResultDto } from "../Dtos/BookSearchResultDto";

export interface IBookService {
  getBookList(query: BookQueryDto): Promise<BookDto[]>;
  searchAladin(keyword: string): Promise<BookSearchResultDto[]>;
  lookupAladin(isbn13: string): Promise<BookSearchResultDto | null>;
}
