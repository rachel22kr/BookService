import { IConfiguration } from "../../Common/Configuration";
import { InvalidOperationError } from "../../Common/Http/Errors";
import { DEFAULT_RETRY_OPTIONS, fetchJsonWithRetry } from "../../Common/Http/ExternalHttp";
import { isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { BookSearchResultDto } from "../Dtos/BookSearchResultDto";
import {
  BrowseGenre, BrowseRegion, browseQuery, cleanAuthors, cleanTitle, hasTranslator, matchesBrowseGenre,
} from "../BrowseGenres";
import { genreFromKdc, loanQueryForGenre } from "../Genre";

const DATA4LIBRARY = "도서관 정보나루";
const RESULT_LIMIT = 40;
const PAGE_SIZE = 200;
const MAX_PAGES = 5; // 시처럼 드문 장르는 인기순 1,000권까지 훑어서 고른다
// 정보나루는 200권 단위 응답이 3초를 넘기는 경우가 많다
const RETRY = { ...DEFAULT_RETRY_OPTIONS, timeoutMs: 10000, maxAttempts: 2 };
const CACHE_MS = 12 * 60 * 60 * 1000; // 하루 호출 횟수 제한이 있어 12시간 동안 재사용
const PERIOD_DAYS = 90;

interface RankingOptions {
  foreign?: boolean;
  genre?: string;
}

export function isKoreanEdition(isbn: string): boolean {
  return /^(97889|97911)\d{8}$/.test(isbn);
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

type PopularGenreBook = BookSearchResultDto & { loanCount: number };

interface LoanItemResponse {
  response?: {
    error?: string;
    docs?: { doc: LoanItemDoc }[];
  };
}

function ymd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toResult(doc: LoanItemDoc): PopularGenreBook {
  const classNo = (doc.class_no ?? "").trim();
  return {
    title: cleanTitle(doc.bookname),
    author: cleanAuthors(doc.authors),
    publisher: (doc.publisher ?? "").trim(),
    totalPages: 0,
    isbn13: (doc.isbn13 ?? "").trim(),
    cover: doc.bookImageURL ?? "",
    category: classNo ? `KDC ${classNo}` : "",
    genre: genreFromKdc(classNo) ?? "",
    loanCount: Number(doc.loan_count) || 0,
  };
}

// 국내/해외 + 장르별 최근 인기대출 도서 (도서관 정보나루)
export class GenreBrowseService {
  private readonly cache = new Map<string, { at: number; books: PopularGenreBook[] }>();
  private readonly pending = new Map<string, Promise<PopularGenreBook[]>>();

  constructor(private readonly config: IConfiguration, private readonly now: () => Date = () => new Date()) {}

  async popularBooks(genre: BrowseGenre, region: BrowseRegion): Promise<BookSearchResultDto[]> {
    const books = await this.getPopular(`${region}|${genre.label}`, browseQuery(genre, region),
      doc => matchesBrowseGenre(genre, region, doc));
    return books.map(({ loanCount, ...book }) => book);
  }

  async popularForGenres(genres: readonly string[]): Promise<PopularGenreBook[]> {
    const requests = genres.flatMap(genre => {
      const query = loanQueryForGenre(genre);
      return query ? [this.getPopular(`recommendations|${genre}`, query, doc =>
        !(doc.addition_symbol ?? "").trim().startsWith("7") && genreFromKdc(doc.class_no) === genre)] : [];
    });
    const results = await Promise.allSettled(requests);
    const books = results.flatMap(result => result.status === "fulfilled" ? result.value : []);
    const failure = results.find(result => result.status === "rejected");
    if (!books.length && failure) throw failure.reason;
    return books;
  }

  async rankedBooks(startDt: string, endDt: string, { foreign = false, genre }: RankingOptions = {}): Promise<PopularGenreBook[]> {
    const key = `ranking|${startDt}|${endDt}|${foreign}|${genre ?? ""}`;
    const query = {
      startDt, endDt,
      ...(genre ? loanQueryForGenre(genre) : {}),
      ...(foreign ? { book_dvsn: "oversea" } : {}),
    };
    return this.getPopular(key, query, doc => {
      if ((doc.addition_symbol ?? "").trim().startsWith("7")) return false;
      if (genre && genreFromKdc(doc.class_no) !== genre) return false;
      if (!foreign) return true;
      const isbn = (doc.isbn13 ?? "").trim();
      return /^(978|979)\d{10}$/.test(isbn) && !isKoreanEdition(isbn)
        && !hasTranslator(doc.authors) && !/[가-힣]/.test(doc.bookname ?? "");
    }, 50, genre ? PAGE_SIZE : 60);
  }

  private getPopular(key: string, query: Record<string, string>, matches: (doc: LoanItemDoc) => boolean, limit = RESULT_LIMIT, pageSize = PAGE_SIZE): Promise<PopularGenreBook[]> {
    const cached = this.cache.get(key);
    if (cached && this.now().getTime() - cached.at < CACHE_MS) return Promise.resolve(cached.books);
    const pending = this.pending.get(key);
    if (pending) return pending;

    const request = this.fetchPopular(query, matches, limit, pageSize).then(books => {
      this.cache.set(key, { at: this.now().getTime(), books });
      return books;
    }).finally(() => this.pending.delete(key));
    this.pending.set(key, request);
    return request;
  }

  private async fetchPopular(query: Record<string, string>, matches: (doc: LoanItemDoc) => boolean, limit: number, pageSize: number): Promise<PopularGenreBook[]> {
    const authKey = this.config.get("Data4Library:AuthKey");
    if (isNullOrWhiteSpace(authKey))
      throw new InvalidOperationError("도서관 정보나루 인증키가 설정되지 않았습니다. (환경변수 Data4Library__AuthKey 확인)");

    const end = this.now();
    end.setDate(end.getDate() - 1);
    const start = new Date(end);
    start.setDate(start.getDate() - PERIOD_DAYS);
    const base = {
      authKey: authKey!,
      format: "json",
      pageSize: String(pageSize),
      startDt: ymd(start),
      endDt: ymd(end),
      ...query,
    };
    const fetchPage = async (pageNo: number): Promise<LoanItemDoc[]> => {
      const params = new URLSearchParams({ ...base, pageNo: String(pageNo) });
      const data = await fetchJsonWithRetry<LoanItemResponse | null>(
        DATA4LIBRARY, `https://data4library.kr/api/loanItemSrch?${params}`, {}, RETRY);
      if (data?.response?.error) throw new InvalidOperationError(`${DATA4LIBRARY} 오류: ${data.response.error}`);
      return (data?.response?.docs ?? []).map(item => item.doc).filter(Boolean);
    };

    const seen = new Set<string>();
    const books: PopularGenreBook[] = [];
    const collect = (docs: LoanItemDoc[]) => {
      for (const doc of docs) {
        if (books.length >= limit) return;
        if (!matches(doc)) continue;
        const book = toResult(doc);
        // 같은 책의 다른 판·권(ISBN만 다름)은 한 번만
        const sameBook = `${book.title}|${book.author}`;
        if (!book.isbn13 || seen.has(book.isbn13) || seen.has(sameBook)) continue;
        seen.add(book.isbn13).add(sameBook);
        books.push(book);
      }
    };

    const first = await fetchPage(1);
    collect(first);
    if (books.length < limit && first.length >= pageSize) {
      const pages = Array.from({ length: MAX_PAGES - 1 }, (_, i) => i + 2);
      if (pageSize === PAGE_SIZE) {
        const rest = await Promise.all(pages.map(page => fetchPage(page).catch(() => [] as LoanItemDoc[])));
        for (const docs of rest) collect(docs);
      } else {
        for (const page of pages) {
          const docs = await fetchPage(page).catch(error => {
            if (!books.length) throw error;
            return [];
          });
          collect(docs);
          if (books.length >= limit || docs.length < pageSize) break;
        }
      }
    }
    return books;
  }
}
