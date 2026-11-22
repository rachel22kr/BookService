// 책 검색 화면의 "국내도서 / 해외도서 → 장르" 메뉴용 장르 정의
// 데이터는 도서관 정보나루 인기대출도서 API(loanItemSrch)를 쓰고, 장르는 KDC 분류번호로 고른다.
// - kdc: KDC 대분류 한 자리 (";"로 여러 개)          예: "4" 자연과학
// - dtlKdc: KDC 중분류 두 자리 (";"로 여러 개)       예: "59" 가정학
// - addCode: ISBN 부가기호 첫 자리(독자대상)         예: "5" 중·고등 학습참고서
// - include/exclude: 응답의 class_no 앞부분으로 한 번 더 거름  예: "594" 요리
// - literature: 문학 형식(KDC 8x1 시, 8x3 소설, 8x4 수필). 국내=한국문학(81x), 해외=외국문학(82x~89x)
//   문학이 아닌 장르는 KDC에 나라 구분이 없어서 "번역자가 있으면 해외도서"로 나눈다.

export type BrowseRegion = "domestic" | "foreign";

export interface BrowseGenre {
  label: string;
  kdc?: string;
  dtlKdc?: string;
  addCode?: string;
  include?: readonly string[];
  exclude?: readonly string[];
  titlePattern?: RegExp;
  literature?: 1 | 3 | 4;
  domesticOnly?: boolean;
}

export const BROWSE_GENRES: readonly BrowseGenre[] = [
  { label: "소설", literature: 3 },
  { label: "시", literature: 1 },
  { label: "에세이", literature: 4 },
  { label: "인문", kdc: "1", exclude: ["199"] },
  { label: "가정/육아", dtlKdc: "59", exclude: ["594"] },
  { label: "요리", dtlKdc: "59", include: ["594"] },
  { label: "건강", dtlKdc: "51" },
  { label: "취미/실용/스포츠", dtlKdc: "63;69" },
  { label: "경제/경영", dtlKdc: "32", exclude: ["325.21"] },
  { label: "자기계발", dtlKdc: "18;19;32", include: ["199", "325.21", "181.8"] },
  { label: "정치/사회", dtlKdc: "30;31;33;34;35;36;37;38;39" },
  { label: "역사/문화", kdc: "9", exclude: ["98"] },
  { label: "종교", kdc: "2" },
  { label: "예술/대중문화", dtlKdc: "60;61;62;64;65;66;67;68" },
  // 영어 원서 리더스(Magic Tree House 등)도 학습참고서로 분류돼 있어서 한글 제목만
  { label: "중/고등참고서", addCode: "5", exclude: ["8"], titlePattern: /[가-힣]/, domesticOnly: true },
  { label: "기술/공학", dtlKdc: "50;52;53;54;55;56;57;58" },
  { label: "외국어", dtlKdc: "70;72;73;74;75;76;77;78;79" },
  { label: "과학", kdc: "4" },
  // 도서관 대출 순위에는 문제집이 거의 없어서 실용·전문서 중 제목으로 고른다 (공부법·입시·면접·자격증 등)
  {
    label: "취업/수험", addCode: "1;9", dtlKdc: "32;33;35;36;37;71;74;91",
    titlePattern: /취업|면접|자소서|자기소개서|공무원|자격증|기출|합격|수험|시험|NCS|토익|토플|한국사능력|입시|수능|공부법/i,
  },
  { label: "여행", dtlKdc: "98" },
  { label: "컴퓨터", dtlKdc: "00", include: ["004", "005"] },
];

export function findBrowseGenre(label: string): BrowseGenre | undefined {
  return BROWSE_GENRES.find(genre => genre.label === label);
}

// 저자 표기에 번역자가 있는지 ("앤디 위어 지음 ;강동혁 옮김", "지은이: 클레어 키건 ;옮긴이: 홍한별", "홍길동 역")
export function hasTranslator(authors: string | undefined): boolean {
  return /옮김|옮긴이|번역|역자|譯|(?:^|[\s;:])역(?:[\s:;]|$)/.test(authors ?? "");
}

// 정보나루 저자 표기 정리: "지은이: 김애란" → "김애란", "앤디 위어 지음 ;강동혁 옮김" → "앤디 위어, 강동혁 옮김"
export function cleanAuthors(authors: string | undefined): string {
  return (authors ?? "")
    .split(/[;,]/)
    .map(part => {
      const text = part.replace(/[\[\]]/g, "").trim();
      const translator = /옮김|옮긴이|번역|역자/.test(text);
      const name = text
        .replace(/^[^:]*:\s*/, "")
        .replace(/\s*(?:지음|글|저|옮김|번역|역|그림|엮음|편)\s*$/, "")
        .trim();
      return name && translator ? `${name} 옮김` : name;
    })
    .filter(Boolean)
    .join(", ");
}

// "안녕이라 그랬어 :김애란 소설 " → "안녕이라 그랬어" (부제 제거, 카카오 검색 결과와 비슷하게)
export function cleanTitle(bookname: string | undefined): string {
  const title = (bookname ?? "").trim();
  const main = title.split(/\s+[:=]/)[0].trim();
  return main || title;
}

// 정보나루 응답 한 권이 이 장르·지역에 맞는지
export function matchesBrowseGenre(
  genre: BrowseGenre,
  region: BrowseRegion,
  book: { class_no?: string; authors?: string; addition_symbol?: string; bookname?: string }
): boolean {
  const classNo = (book.class_no ?? "").trim();
  const addition = (book.addition_symbol ?? "").trim();
  // 아동 도서(부가기호 첫 자리 7)는 인기대출 상위를 거의 차지해서 뺀다
  if (addition.startsWith("7")) return false;

  if (genre.literature) {
    const pattern = region === "domestic" ? new RegExp(`^81${genre.literature}`) : new RegExp(`^8[2-9]${genre.literature}`);
    return pattern.test(classNo);
  }
  if (genre.include && !genre.include.some(prefix => classNo.startsWith(prefix))) return false;
  if (genre.exclude?.some(prefix => classNo.startsWith(prefix))) return false;
  if (genre.titlePattern && !genre.titlePattern.test(book.bookname ?? "")) return false;
  if (genre.domesticOnly) return region === "domestic";
  return hasTranslator(book.authors) === (region === "foreign");
}

// API 요청에 넣을 분류 조건
export function browseQuery(genre: BrowseGenre, region: BrowseRegion): Record<string, string> {
  if (genre.literature) return { dtl_kdc: region === "domestic" ? "81" : "82;83;84;85;86;87;88;89" };
  const query: Record<string, string> = {};
  if (genre.kdc) query.kdc = genre.kdc;
  if (genre.dtlKdc) query.dtl_kdc = genre.dtlKdc;
  if (genre.addCode) query.addCode = genre.addCode;
  return query;
}
