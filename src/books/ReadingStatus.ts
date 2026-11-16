// 직접 선택한 상태를 우선 적용하고, 그 외에는 현재 페이지와 총 페이지에서 계산한다.
export const READING_STATUSES = ["NotStarted", "Reading", "Completed"] as const;
export type ReadingStatus = (typeof READING_STATUSES)[number];
export type ActiveReadingStatus = Exclude<ReadingStatus, "Completed">;

export function readingStatusOf(
  currentPage: number, totalPages: number, completedManually = false, activeStatusOverride: ActiveReadingStatus | null = null
): ReadingStatus {
  if (completedManually) return "Completed";
  if (activeStatusOverride) return activeStatusOverride;
  if (!(currentPage > 0)) return "NotStarted";
  // 총 페이지 수를 모르는 책은 진행도만으로 완독을 판정할 수 없다.
  if (totalPages > 0 && currentPage >= totalPages) return "Completed";
  return "Reading";
}
