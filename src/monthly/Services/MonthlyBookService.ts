import { AppDbContext } from "../../Data/AppDbContext";
import { IConfiguration } from "../../Common/Configuration";
import { InvalidOperationError } from "../../Common/Http/Errors";
import { DEFAULT_RETRY_OPTIONS, fetchJsonWithRetry } from "../../Common/Http/ExternalHttp";
import { isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { cleanAuthors, cleanTitle } from "../../books/BrowseGenres";
import { genreFromKdc } from "../../books/Genre";

const DATA4LIBRARY = "도서관 정보나루";
const BOOK_LIMIT = 50;
const PAGE_SIZE = 200;
const RETRY = { ...DEFAULT_RETRY_OPTIONS, timeoutMs: 10000, maxAttempts: 2 };
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export interface MonthlyBookDto {
  rank: number;
  isbn13: string;
  title: string;
  author: string;
  publisher: string;
  cover: string;
  genre: string;
  loanCount: number;
}

export interface MonthlyBooksDto {
  month: string; // "2026-10"
  books: MonthlyBookDto[];
}

interface LoanItemDoc {
  bookname?: string;
  authors?: string;
  publisher?: string;
  isbn13?: string;
  addition_symbol?: string;
  class_no?: string;
  bookImageURL?: string;
  loan_count?: string | number;
}

interface Row {
  rank: number;
  isbn13: string;
  title: string;
  author: string;
  publisher: string;
  cover: string;
  classNo: string;
  loanCount: number;
}

// 지난달 ("2026-11-23" 기준 → "2026-10"). 한국 시간 기준으로 달을 나눈다.
export function previousMonth(now: Date): string {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const year = kst.getUTCFullYear();
  const month = kst.getUTCMonth(); // 0 = 1월 → 지난달은 전년도 12월
  return month === 0 ? `${year - 1}-12` : `${year}-${String(month).padStart(2, "0")}`;
}

function monthRange(month: string): { startDt: string; endDt: string } {
  const [year, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { startDt: `${month}-01`, endDt: `${month}-${String(lastDay).padStart(2, "0")}` };
}

function toDto(row: Row): MonthlyBookDto {
  return {
    rank: row.rank,
    isbn13: row.isbn13,
    title: row.title,
    author: row.author,
    publisher: row.publisher,
    cover: row.cover,
    genre: genreFromKdc(row.classNo) ?? "",
    loanCount: row.loanCount,
  };
}

// 월간 인기 도서: 지난달 전국 도서관 대출 순위 (도서관 정보나루)
// - 처음 요청될 때 정보나루에서 받아 DB에 저장하고, 그 달 동안은 DB에서만 읽는다
// - 새 달 자료를 아직 못 받으면(정보나루 지연·오류) 저장된 가장 최근 달을 보여준다
export class MonthlyBookService {
  private inFlight = new Map<string, Promise<void>>();

  constructor(
    private readonly db: AppDbContext,
    private readonly config: IConfiguration,
    private readonly now: () => Date = () => new Date()
  ) {}

  async getLatest(): Promise<MonthlyBooksDto> {
    const target = previousMonth(this.now());
    let books = await this.load(target);
    if (!books.length) {
      try {
        await this.importOnce(target);
        books = await this.load(target);
      } catch (ex) {
        console.warn(`[월간 인기 도서] ${target} 가져오기 실패: ${ex instanceof Error ? ex.message : String(ex)}`);
      }
    }
    if (books.length) return { month: target, books };

    const { rows } = await this.db.query<{ month: string }>(
      `SELECT "Month" AS month FROM "MonthlyPopularBooks" ORDER BY "Month" DESC LIMIT 1`
    );
    const latest = rows[0]?.month;
    if (!latest) throw new InvalidOperationError("월간 인기 도서를 아직 불러오지 못했어요. 잠시 후 다시 시도해주세요.");
    return { month: latest, books: await this.load(latest) };
  }

  private async load(month: string): Promise<MonthlyBookDto[]> {
    const { rows } = await this.db.query<Row>(
      `SELECT "Rank" AS rank, "Isbn13" AS isbn13, "Title" AS title, "Author" AS author, "Publisher" AS publisher,
              "Cover" AS cover, "ClassNo" AS "classNo", "LoanCount" AS "loanCount"
       FROM "MonthlyPopularBooks" WHERE "Month" = $1 ORDER BY "Rank"`,
      [month]
    );
    return rows.map(toDto);
  }

  // 같은 달을 여러 요청이 동시에 가져오지 않게 한 번만 실행
  private importOnce(month: string): Promise<void> {
    let running = this.inFlight.get(month);
    if (!running) {
      running = this.import(month).finally(() => this.inFlight.delete(month));
      this.inFlight.set(month, running);
    }
    return running;
  }

  private async import(month: string): Promise<void> {
    const authKey = this.config.get("Data4Library:AuthKey");
    if (isNullOrWhiteSpace(authKey))
      throw new InvalidOperationError("도서관 정보나루 인증키가 설정되지 않았습니다. (환경변수 Data4Library__AuthKey 확인)");

    const params = new URLSearchParams({ authKey: authKey!, format: "json", pageNo: "1", pageSize: String(PAGE_SIZE), ...monthRange(month) });
    const data = await fetchJsonWithRetry<{ response?: { error?: string; docs?: { doc: LoanItemDoc }[] } } | null>(
      DATA4LIBRARY, `http://data4library.kr/api/loanItemSrch?${params}`, {}, RETRY);
    if (data?.response?.error) throw new InvalidOperationError(`${DATA4LIBRARY} 오류: ${data.response.error}`);

    const rows: Row[] = [];
    const seen = new Set<string>();
    for (const { doc } of data?.response?.docs ?? []) {
      if (!doc) continue;
      // 아동 도서(부가기호 첫 자리 7)는 빼고, 같은 책의 다른 판·권은 한 번만
      if ((doc.addition_symbol ?? "").trim().startsWith("7")) continue;
      const isbn13 = (doc.isbn13 ?? "").trim();
      const title = cleanTitle(doc.bookname);
      const author = cleanAuthors(doc.authors);
      const sameBook = `${title}|${author}`;
      if (!isbn13 || !title || seen.has(isbn13) || seen.has(sameBook)) continue;
      seen.add(isbn13).add(sameBook);
      rows.push({
        rank: rows.length + 1,
        isbn13,
        title,
        author,
        publisher: (doc.publisher ?? "").trim(),
        cover: doc.bookImageURL ?? "",
        classNo: (doc.class_no ?? "").trim(),
        loanCount: Number(doc.loan_count) || 0,
      });
      if (rows.length >= BOOK_LIMIT) break;
    }
    if (!rows.length) return;

    const values: unknown[] = [];
    const placeholders = rows.map((row, i) => {
      values.push(month, row.rank, row.isbn13, row.title, row.author, row.publisher, row.cover, row.classNo, row.loanCount);
      const base = i * 9;
      return `(${Array.from({ length: 9 }, (_, k) => `$${base + k + 1}`).join(", ")}, now())`;
    });
    // 다른 서버 인스턴스가 먼저 저장했으면 그대로 둔다
    await this.db.query(
      `INSERT INTO "MonthlyPopularBooks"
         ("Month", "Rank", "Isbn13", "Title", "Author", "Publisher", "Cover", "ClassNo", "LoanCount", "FetchedAt")
       VALUES ${placeholders.join(", ")}
       ON CONFLICT ("Month", "Rank") DO NOTHING`,
      values
    );
  }
}
