import type { ActiveReadingStatus } from "../../books/ReadingStatus";

export interface UserBook {
  id: number;
  userId: number;
  bookId: number;
  currentPage: number;
  completedManually: boolean;
  activeStatusOverride: ActiveReadingStatus | null;
  addedAt: Date;
}
