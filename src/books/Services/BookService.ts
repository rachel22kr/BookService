import { AppDbContext } from "../../Data/AppDbContext";
import { IConfiguration } from "../../Common/Configuration";
import { ExternalServiceError, InvalidOperationError } from "../../Common/Http/Errors";
import { DEFAULT_RETRY_OPTIONS, fetchJsonWithRetry } from "../../Common/Http/ExternalHttp";
import { InputValidator, isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { KakaoBookDocument, KakaoBookResponse } from "../Dtos/Kakao/KakaoBookResponse";
import { BookDto } from "../Dtos/BookDto";
import { BookQueryDto } from "../Dtos/BookQueryDto";
import { BookSearchResultDto } from "../Dtos/BookSearchResultDto";
import { SeojiDoc, SeojiResponse } from "../Dtos/Seoji/SeojiResponse";
import { genreFromKdc, parsePageCount, seojiClassCode } from "../Genre";
import { BookPopularity, BookSearchOptions, IBookService } from "./IBookService";

// C# Uri.EscapeDataString과 동일 (RFC 3986 unreserved 외 모두 인코딩)
function escapeDataString(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

const KAKAO = "카카오 도서 검색";
const SEOJI = "국립중앙도서관 서지정보";
const DATA4LIBRARY = "도서관 정보나루";

// ISBN-10 → ISBN-13 (978 접두 + 체크 숫자 재계산)
function toIsbn13(isbn10: string): string {
  const body = "978" + isbn10.slice(0, 9);
  const sum = [...body].reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return body + ((10 - (sum % 10)) % 10);
}

// 카카오 isbn 필드("ISBN10 ISBN13")에서 ISBN13 추출. 없으면 ISBN10을 변환, 둘 다 없으면 ""
function pickIsbn13(isbn: string | undefined): string {
  const parts = (isbn ?? "").split(/\s+/).filter(Boolean);
  const isbn13 = parts.find((p) => /^\d{13}$/.test(p));
  if (isbn13) return isbn13;
  const isbn10 = parts.find((p) => /^\d{9}[\dX]$/i.test(p));
  return isbn10 ? toIsbn13(isbn10) : "";
}

// 카카오 응답 → 우리 DTO (카카오는 페이지 수를 주지 않음 → totalPages=0)
function fromKakao(doc: KakaoBookDocument): BookSearchResultDto {
  return {
    title: doc.title ?? "",
    author: (doc.authors ?? []).join(", "),
    publisher: doc.publisher ?? "",
    totalPages: 0,
    isbn13: pickIsbn13(doc.isbn),
    cover: doc.thumbnail ?? "",
    category: "",
    genre: "",
  };
}

// 카카오 책 소개는 약 250자에서 문장 중간에 잘려 오므로 마지막으로 끝난 문장까지만 쓴다.
// 끝난 문장이 너무 짧으면(앞부분만 남는 경우) 잘린 곳에 "…"을 붙여 그대로 쓴다.
export function trimDescription(text: string | undefined): string {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  if (!value) return "";
  if (/[.!?。」”"']$/.test(value)) return value;
  const ends = [...value.matchAll(/(?:다|요|죠|까)?[.!?。](?=[\s"”’'」』)]|$)["”’'」』)]*/g)];
  const last = ends.length ? ends[ends.length - 1] : null;
  const cut = last ? last.index! + last[0].length : 0;
  return cut >= value.length * 0.4 ? value.slice(0, cut).trim() : `${value}…`;
}

// 국립중앙도서관 서지정보 → 우리 DTO (페이지 수·KDC 분류 제공)
function fromSeoji(doc: SeojiDoc): BookSearchResultDto {
  const cls = seojiClassCode(doc);
  return {
    title: doc.TITLE ?? "",
    author: doc.AUTHOR ?? "",
    publisher: doc.PUBLISHER ?? "",
    totalPages: parsePageCount(doc.PAGE),
    isbn13: (doc.EA_ISBN ?? "").trim(),
    cover: doc.TITLE_URL ?? "",
    category: cls ? `${cls.source} ${cls.code}` : "",
    genre: genreFromKdc(cls?.code) ?? "",
  };
}


export class BookService implements IBookService {
  constructor(private readonly db: AppDbContext, private readonly config: IConfiguration) {}

  // 책 목록 조회 (검색어 있으면 제목으로 필터링)
  async getBookList(query: BookQueryDto): Promise<BookDto[]> {
    let sql = `SELECT "Id" AS id, "Title" AS title, "Author" AS author,
                      "TotalPages" AS "totalPages", "CreatedAt" AS "createdAt"
               FROM "Books"`;
    const params: unknown[] = [];

    // 검색어 유효한 경우만 필터 적용
    if (InputValidator.isValidKeyword(query.searchKeyword)) {
      const keyword = query.searchKeyword!.trim();
      params.push(keyword);
      sql += ` WHERE strpos("Title", $1) > 0`;
    }

    // UI 바인딩용 DTO로 변환해서 반환
    const result = await this.db.query<BookDto>(sql, params);
    return result.rows;
  }

  async searchKakao(keyword: string, { field = "title", genres = [], sort }: BookSearchOptions = {}): Promise<BookSearchResultDto[]> {
    const target = field === "author" ? "person" : field;
    const url =
      "https://dapi.kakao.com/v3/search/book" +
      `?query=${escapeDataString(keyword)}` +
      `&target=${target}` +
      "&size=20" +
      (sort === "latest" ? "&sort=latest" : "");

    const data = await fetchJsonWithRetry<KakaoBookResponse | null>(KAKAO, url, this.kakaoHeaders());
    const books = (data?.documents ?? []).map(fromKakao);
    if (!genres.length) return books;
    return this.filterSearchGenres(books, genres);
  }

  private async filterSearchGenres(books: BookSearchResultDto[], genres: readonly string[]): Promise<BookSearchResultDto[]> {
    const isbns = [...new Set(books.map(book => book.isbn13).filter(Boolean))];
    if (!isbns.length) return [];
    const { rows } = await this.db.query<{ isbn13: string; genre: string }>(
      `SELECT "Isbn13" AS isbn13, "Genre" AS genre FROM "Books"
       WHERE "Isbn13" = ANY($1::text[]) AND NULLIF(BTRIM("Genre"), '') IS NOT NULL`,
      [isbns]
    );
    const known = new Map(rows.map(row => [row.isbn13, row.genre]));
    const missing = isbns.filter(isbn => !known.has(isbn));
    if (!isNullOrWhiteSpace(this.config.get("Nl:CertKey"))) {
      const parallelLookups = 5;
      for (let offset = 0; offset < missing.length; offset += parallelLookups) {
        await Promise.all(missing.slice(offset, offset + parallelLookups).map(async isbn => {
          const match = await this.lookupSeoji(isbn, { ...DEFAULT_RETRY_OPTIONS, maxAttempts: 1 });
          if (match?.genre) known.set(isbn, match.genre);
        }));
      }
    }
    return books.flatMap(book => {
      const genre = known.get(book.isbn13);
      return genre && genres.includes(genre) ? [{ ...book, genre }] : [];
    });
  }

  // 카카오 ISBN 단건 조회 (제목·저자·표지, 페이지 수 X)
  async lookupKakao(isbn13: string): Promise<BookSearchResultDto | null> {
    const url =
      "https://dapi.kakao.com/v3/search/book" +
      `?query=${escapeDataString(isbn13)}` +
      "&target=isbn" +
      "&size=1";

    const data = await fetchJsonWithRetry<KakaoBookResponse | null>(KAKAO, url, this.kakaoHeaders());
    const doc = data?.documents?.[0];
    if (!doc) return null;

    const book = fromKakao(doc);
    return book.isbn13 === isbn13 ? { ...book, description: trimDescription(doc.contents) } : null;
  }

  // 국립중앙도서관 ISBN 서지정보로 단건 조회 (페이지 수·KDC). 인증키가 없으면 null
  async lookupSeoji(isbn13: string, retryOptions = DEFAULT_RETRY_OPTIONS): Promise<BookSearchResultDto | null> {
    const certKey = this.config.get("Nl:CertKey");
    if (isNullOrWhiteSpace(certKey)) return null;

    // isbn은 앞부분 일치 검색이라 결과에서 정확히 같은 ISBN만 사용
    const url =
      "https://www.nl.go.kr/seoji/SearchApi.do" +
      `?cert_key=${escapeDataString(certKey!)}` +
      "&result_style=json" +
      "&page_no=1" +
      "&page_size=10" +
      `&isbn=${escapeDataString(isbn13)}`;

    const data = await fetchJsonWithRetry<SeojiResponse | null>(SEOJI, url, {}, retryOptions);
    if (!Array.isArray(data?.docs)) {
      if (data?.ERR_CODE || data?.ERR_MESSAGE || data?.RESULT)
        throw new ExternalServiceError(`${SEOJI} 오류: ${data.ERR_CODE ?? ""} ${data.ERR_MESSAGE ?? data.RESULT ?? ""}`.trim());
      return null;
    }
    const doc = data!.docs!.find((d) => (d.EA_ISBN ?? "").trim() === isbn13);
    return doc ? fromSeoji(doc) : null;
  }

  // 책장 추가·단건 조회용: 제목·저자·표지는 카카오, 페이지 수·장르는 국립중앙도서관
  // - 카카오 실패는 그대로 오류 (기본 정보가 없으면 등록 불가)
  // - 국립중앙도서관 실패·키 없음은 페이지 수 0·장르 없이 진행 (보정 스크립트로 나중에 채움)
  async lookupByIsbn(isbn13: string): Promise<BookSearchResultDto | null> {
    const [kakao, seoji] = await Promise.all([
      this.lookupKakao(isbn13),
      this.lookupSeoji(isbn13).catch((ex) => {
        console.warn(`[${SEOJI}] ${isbn13} 조회 실패, 페이지 수·장르 없이 진행: ${ex instanceof Error ? ex.message : String(ex)}`);
        return null;
      }),
    ]);
    if (!kakao && !seoji) return null;

    const base = (kakao ?? seoji)!;
    return {
      ...base,
      title: kakao?.title || seoji?.title || "",
      author: kakao?.author || seoji?.author || "",
      publisher: kakao?.publisher || seoji?.publisher || "",
      cover: kakao?.cover || seoji?.cover || "",
      isbn13,
      totalPages: seoji?.totalPages ?? 0,
      category: seoji?.category ?? "",
      genre: seoji?.genre ?? "",
      description: kakao?.description || (await this.lookupData4LibraryDescription(isbn13)),
    };
  }

  // 카카오에 책 소개가 없을 때만 정보나루 도서 상세에서 가져온다 (하루 호출 제한이 있어서). 실패·키 없음은 ""
  private async lookupData4LibraryDescription(isbn13: string): Promise<string> {
    const authKey = this.config.get("Data4Library:AuthKey");
    if (isNullOrWhiteSpace(authKey)) return "";
    const url = "http://data4library.kr/api/srchDtlList" +
      `?authKey=${escapeDataString(authKey!)}&format=json&isbn13=${escapeDataString(isbn13)}`;
    try {
      const data = await fetchJsonWithRetry<{ response?: { detail?: { book?: { description?: string } }[] } } | null>(
        DATA4LIBRARY, url, {}, { ...DEFAULT_RETRY_OPTIONS, timeoutMs: 5000, maxAttempts: 1 });
      return (data?.response?.detail?.[0]?.book?.description ?? "").replace(/\s+/g, " ").trim();
    } catch (ex) {
      console.warn(`[${DATA4LIBRARY}] ${isbn13} 책 소개 조회 실패: ${ex instanceof Error ? ex.message : String(ex)}`);
      return "";
    }
  }

  async getPopularityByIsbns(isbns: readonly string[]): Promise<Record<string, BookPopularity>> {
    if (!isbns.length) return {};
    const { rows } = await this.db.query<{ isbn13: string; shelfCount: number; likeCount: number }>(
      `SELECT b."Isbn13" AS isbn13,
              (SELECT COUNT(DISTINCT ub."UserId") FROM "UserBooks" ub WHERE ub."BookId" = b."Id")::int AS "shelfCount",
              (SELECT COUNT(*) FROM "BookLikes" bl WHERE bl."BookId" = b."Id")::int AS "likeCount"
       FROM "Books" b WHERE b."Isbn13" = ANY($1::text[])`,
      [isbns]
    );
    const result: Record<string, BookPopularity> = {};
    // 같은 ISBN이 여러 행(직접 등록 등)이면 합산
    for (const { isbn13, shelfCount, likeCount } of rows) {
      const current = result[isbn13] ?? { shelfCount: 0, likeCount: 0 };
      result[isbn13] = { shelfCount: current.shelfCount + shelfCount, likeCount: current.likeCount + likeCount };
    }
    return result;
  }

  private kakaoHeaders(): RequestInit {
    const apiKey = this.config.get("Kakao:RestApiKey");
    if (isNullOrWhiteSpace(apiKey))
      throw new InvalidOperationError("카카오 REST API 키가 설정되지 않았습니다. (환경변수 Kakao__RestApiKey 확인)");
    return { headers: { Authorization: `KakaoAK ${apiKey}` } };
  }

}
