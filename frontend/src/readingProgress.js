export function progressOf(book) {
  const current = Number.isFinite(book.currentPage) && book.currentPage >= 0 ? book.currentPage : null;
  const total = Number.isFinite(book.totalPages) && book.totalPages > 0 ? book.totalPages : null;
  const percent = current !== null && total !== null
    ? Math.round(Math.min(1, current / total) * 1000) / 10 : null;
  return { current, total, percent };
}

export const READING_STATUS_LABELS = { NotStarted: '읽기 전', Reading: '읽는 중', Completed: '완독' };

// The API returns manual or page-based status. Older responses can fall back to page-based status.
// Without either, return null when the current page is unknown.
export function statusOf(book) {
  if (Object.hasOwn(READING_STATUS_LABELS, book.status)) return book.status;
  const { current, total } = progressOf(book);
  if (current === null) return null;
  if (current === 0) return 'NotStarted';
  return total !== null && current >= total ? 'Completed' : 'Reading';
}
