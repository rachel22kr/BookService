// 독서 상태는 저장하지 않고 현재 페이지와 총 페이지에서 계산한다.
// 별도 컬럼으로 두면 진행도 갱신과 상태가 어긋날 수 있기 때문.
export type ReadingStatus = "NotStarted" | "Reading" | "Completed";

export function readingStatusOf(currentPage: number, totalPages: number): ReadingStatus {
  if (!(currentPage > 0)) return "NotStarted";
  // 총 페이지 수를 모르는 책(0)은 완독 여부를 알 수 없으므로 읽는 중으로 본다.
  if (totalPages > 0 && currentPage >= totalPages) return "Completed";
  return "Reading";
}
