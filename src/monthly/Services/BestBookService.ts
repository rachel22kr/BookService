import { GenreBrowseService, isKoreanEdition } from "../../books/Services/GenreBrowseService";
import { MonthlyBookDto, MonthlyBookService } from "./MonthlyBookService";

export const BEST_TABS = ["daily", "monthly", "yearly", "steady", "domestic", "foreign", "genre"] as const;
export type BestTab = typeof BEST_TABS[number];

interface BestBooksDto {
  period: string;
  books: MonthlyBookDto[];
}

const KST_OFFSET = 9 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const ymd = (date: Date | number) => new Date(date).toISOString().slice(0, 10);
const TOP_BOOKS = 50;
const koreanMonth = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long" });
const koreanDate = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric" });
const koreanDay = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long",
});

export class BestBookService {
  constructor(
    private readonly monthly: Pick<MonthlyBookService, "getLatest">,
    private readonly browse: Pick<GenreBrowseService, "rankedBooks">,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async get(tab: BestTab, genre = ""): Promise<BestBooksDto> {
    const today = new Date(this.now().getTime() + KST_OFFSET);
    const year = today.getUTCFullYear();
    if (tab === "monthly" || tab === "domestic" || (tab === "genre" && !genre)) {
      const { month, books } = await this.monthly.getLatest();
      const period = `${koreanMonth.format(new Date(`${month}-01`))} 대출 순위`;
      return tab === "domestic"
        ? { period: `${period} 상위 50권 중 국내 판본`, books: addRanks(books.filter(book => isKoreanEdition(book.isbn13))) }
        : { period, books };
    }
    if (tab === "daily") {
      for (let daysAgo = 1; daysAgo <= 7; daysAgo++) {
        const day = ymd(today.getTime() - daysAgo * DAY);
        const books = await this.browse.rankedBooks(day, day);
        if (books.length) return { period: `${koreanDay.format(new Date(day))} 대출 순위`, books: addRanks(books) };
      }
      return { period: "최근 7일 일간 대출 순위", books: [] };
    }
    if (tab === "steady") {
      const { month, books } = await this.monthly.getLatest();
      const priorYear = Math.min(year - 1, Number(month.slice(0, 4)) - 1);
      const annual = await this.browse.rankedBooks(`${priorYear}-01-01`, `${priorYear}-12-31`);
      const monthlyCounts = new Map(books.map(book => [book.isbn13, book.loanCount]));
      const steady = annual.filter(book => monthlyCounts.has(book.isbn13))
        .map(book => ({ ...book, loanCount: book.loanCount + monthlyCounts.get(book.isbn13)! }))
        .sort((a, b) => b.loanCount - a.loanCount);
      return { period: `${priorYear}년 연간·${koreanMonth.format(new Date(`${month}-01`))} 월간 순위에 모두 오른 책의 누적 대출 순위`, books: addRanks(steady) };
    }
    if (tab === "yearly") {
      const priorYear = year - 1;
      return {
        period: `${priorYear}년 대출 순위`,
        books: addRanks(await this.browse.rankedBooks(`${priorYear}-01-01`, `${priorYear}-12-31`)),
      };
    }

    // 장르별 목록은 드문 장르도 찾을 수 있도록 최근 완료된 3개월을 사용한다.
    const lastCompleteMonth = Date.UTC(year, today.getUTCMonth(), 0);
    const firstMonth = Date.UTC(year, today.getUTCMonth() - (tab === "genre" ? 3 : 1), 1);
    const books = await this.browse.rankedBooks(ymd(firstMonth), ymd(lastCompleteMonth),
      tab === "foreign" ? { foreign: true } : { genre });
    return { period: `${koreanDate.format(firstMonth)} ~ ${koreanDate.format(lastCompleteMonth)} 대출 순위`, books: addRanks(books) };
  }
}

function addRanks(books: readonly Omit<MonthlyBookDto, "rank">[]): MonthlyBookDto[] {
  return books.slice(0, TOP_BOOKS).map((book, index) => ({ ...book, rank: index + 1 }));
}
