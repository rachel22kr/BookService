import type { ActiveReadingStatus, ReadingStatus } from "../ReadingStatus";

export interface MyBookDto {
  bookId: number;
  title: string;
  author: string;
  totalPages: number;
  cover: string | null;
  publisher: string | null;
  isbn13: string | null;
  currentPage: number;
  completedManually: boolean;
  activeStatusOverride: ActiveReadingStatus | null;
  status: ReadingStatus;
  addedAt: Date;
}
