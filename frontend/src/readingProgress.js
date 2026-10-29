// Page counts describe progress only; the API does not expose a reading status.
export function progressOf(book) {
  const current = Number.isFinite(book.currentPage) && book.currentPage >= 0 ? book.currentPage : null;
  const total = Number.isFinite(book.totalPages) && book.totalPages > 0 ? book.totalPages : null;
  const percent = current !== null && total !== null
    ? Math.round(Math.min(1, current / total) * 1000) / 10 : null;
  return { current, total, percent };
}
