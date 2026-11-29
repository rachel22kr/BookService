// 한국십진분류(KDC) → 취향 분석용 장르
// 문학(8xx)은 끝자리로 시·희곡·소설·에세이를 나누고, 나머지는 대분류(경제·경영만 따로) 기준
// 예: "813.7" → "소설", "325.1" → "경제·경영", 빈 값·숫자 아님 → null
const MAIN_CLASS: Record<number, string> = {
  0: "총류",
  1: "철학·심리",
  2: "종교",
  3: "사회과학",
  4: "자연과학",
  5: "기술·공학",
  6: "예술",
  7: "언어",
  8: "문학",
  9: "역사·지리",
};

const LITERATURE_FORM: Record<number, string> = { 1: "시", 2: "희곡", 3: "소설", 4: "에세이" };

// genreFromKdc가 돌려줄 수 있는 장르 전체 (직접 등록 시 허용 목록)
export const BOOK_GENRES: readonly string[] = [
  ...Object.values(MAIN_CLASS),
  ...Object.values(LITERATURE_FORM),
  "경제·경영",
];

export function genreFromKdc(kdc: string | null | undefined): string | null {
  const digits = (kdc ?? "").match(/\d{1,3}/)?.[0];
  if (!digits) return null;
  const code = Number(digits.padEnd(3, "0"));
  const main = Math.floor(code / 100);

  if (main === 8 && code >= 810) return LITERATURE_FORM[code % 10] ?? "문학";
  if (code >= 320 && code < 330) return "경제·경영";
  return MAIN_CLASS[main] ?? null;
}

export function loanQueryForGenre(genre: string): Record<string, string> | undefined {
  if (genre === "경제·경영") return { dtl_kdc: "32" };
  if (Object.values(LITERATURE_FORM).includes(genre)) return { kdc: "8" };
  const mainClass = Object.entries(MAIN_CLASS).find(([, label]) => label === genre);
  if (mainClass) return { kdc: mainClass[0] };
}

// 국립중앙도서관 서지정보에서 장르 계산에 쓸 분류 번호
// 실제 응답은 KDC가 비어 있는 경우가 많아 아래 순서로 대신 씀 (2026-11-13 실제 응답 확인)
// 1. KDC ("813.7")
// 2. ISBN 부가기호 EA_ADD_CODE의 뒤 3자리 = 내용분류 ("03810" → "810" 한국문학, "03320" → "320" 경제)
// 3. SUBJECT = KDC 대분류 한 자리 ("8" → 문학)
export function seojiClassCode(doc: { KDC?: string; EA_ADD_CODE?: string; SUBJECT?: string }): { code: string; source: string } | null {
  const kdc = (doc.KDC ?? "").trim();
  if (/^\d/.test(kdc)) return { code: kdc, source: "KDC" };
  const addCode = (doc.EA_ADD_CODE ?? "").trim();
  if (/^\d{5}$/.test(addCode)) return { code: addCode.slice(2), source: "부가기호" };
  const subject = (doc.SUBJECT ?? "").trim();
  if (/^\d$/.test(subject)) return { code: subject, source: "주제" };
  return null;
}

// 서지정보의 쪽수 문자열 → 숫자 ("304", "304 p.", "xii, 304p", "2권 304쪽" → 304). 없거나 이상하면 0
export function parsePageCount(page: string | number | null | undefined): number {
  const valid = (n: number) => (Number.isInteger(n) && n > 0 && n < 20000 ? n : 0);
  if (typeof page === "number") return valid(page);
  const text = page ?? "";
  const withUnit = text.match(/(\d+)\s*(?:p\b|p\.|쪽|면)/i);
  if (withUnit) return valid(Number(withUnit[1]));
  const first = text.match(/\d+/);
  return first ? valid(Number(first[0])) : 0;
}
