// 알라딘 categoryName → 취향 분석용 장르 (두 번째 단계)
// "국내도서>소설/시/희곡>한국소설" → "소설/시/희곡". "국내도서"처럼 두 번째 단계가 없으면 null
export function genreOf(category: string | null | undefined): string | null {
  const parts = (category ?? "").split(">").map((p) => p.trim()).filter(Boolean);
  return parts[1] ?? null;
}
