import { ReadingStatus } from "../ReadingStatus";

export interface MyBookDto {
  bookId: number;
  title: string;
  author: string;
  totalPages: number;
  cover: string | null;
  publisher: string | null;
  isbn13: string | null;
  currentPage: number;
  status: ReadingStatus;
  addedAt: Date;
}
