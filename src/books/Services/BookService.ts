import { AppDbContext } from "../../Data/AppDbContext";
import { IConfiguration } from "../../Common/Configuration";
import { InvalidOperationError } from "../../Common/Http/Errors";
import { fetchJsonWithRetry } from "../../Common/Http/ExternalHttp";
import { InputValidator, isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { AladinSearchResponse } from "../Dtos/Aladin/AladinSearchResponse";
import { KakaoBookDocument, KakaoBookResponse } from "../Dtos/Kakao/KakaoBookResponse";
import { BookDto } from "../Dtos/BookDto";
import { BookQueryDto } from "../Dtos/BookQueryDto";
import { BookSearchResultDto } from "../Dtos/BookSearchResultDto";
import { IBookService } from "./IBookService";

// C# Uri.EscapeDataString과 동일 (RFC 3986 unreserved 외 모두 인코딩)
function escapeDataString(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()
  );
}

const ALADIN = "알라딘 도서 검색";
const KAKAO = "카카오 도서 검색";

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
  };
}

// 알라딘은 키 오류 등을 HTTP 200 + { errorCode, errorMessage } 로 돌려줌
// 기존처럼 결과 없음으로 처리하되, 원인을 알 수 있게 로그만 남김
function logAladinError(data: AladinSearchResponse | null): void {
  if (data?.errorCode !== undefined)
    console.warn(`[${ALADIN}] errorCode=${data.errorCode} ${data.errorMessage ?? ""}`);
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

  // 카카오 책 검색 API로 책 검색 (제목 키워드). 페이지 수는 책장 추가 시 알라딘 단건 조회로 채움
  async searchKakao(keyword: string): Promise<BookSearchResultDto[]> {
    const url =
      "https://dapi.kakao.com/v3/search/book" +
      `?query=${escapeDataString(keyword)}` +
      "&target=title" +
      "&size=20";

    const data = await fetchJsonWithRetry<KakaoBookResponse | null>(KAKAO, url, this.kakaoHeaders());
    return (data?.documents ?? []).map(fromKakao);
  }

  // 카카오 ISBN 단건 조회 (알라딘에 없는 책의 대체 경로, 페이지 수 X)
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
    return book.isbn13 === isbn13 ? book : null;
  }

  // 알라딘 ItemSearch API로 책 검색 (제목 키워드)
  // 주의: ItemSearch는 페이지 수 안 줌 → TotalPages=0으로 옴. 상세는 LookupAladin으로
  async searchAladin(keyword: string): Promise<BookSearchResultDto[]> {
    const ttbKey = this.getTtbKey();

    const url =
      "https://www.aladin.co.kr/ttb/api/ItemSearch.aspx" +
      `?ttbkey=${ttbKey}` +
      `&Query=${escapeDataString(keyword)}` +
      "&QueryType=Title" +
      "&SearchTarget=Book" +
      "&MaxResults=20" +
      "&output=js" +
      "&Version=20131101";

    const data = await fetchJsonWithRetry<AladinSearchResponse | null>(ALADIN, url);
    logAladinError(data);
    if (!data?.item) return [];

    // 알라딘 응답 → 우리 DTO로 변환
    return data.item.map((i) => ({
      title: i.title ?? "",
      author: i.author ?? "",
      publisher: i.publisher ?? "",
      totalPages: 0,
      isbn13: i.isbn13 ?? "",
      cover: i.cover ?? "",
      category: i.categoryName ?? "",
    }));
  }

  // 알라딘 ItemLookUp API로 ISBN13 단건 조회 (페이지 수까지 포함)
  async lookupAladin(isbn13: string): Promise<BookSearchResultDto | null> {
    const ttbKey = this.getTtbKey();

    const url =
      "https://www.aladin.co.kr/ttb/api/ItemLookUp.aspx" +
      `?ttbkey=${ttbKey}` +
      "&itemIdType=ISBN13" +
      `&ItemId=${escapeDataString(isbn13)}` +
      "&output=js" +
      "&Version=20131101" +
      "&OptResult=itemPage";

    const data = await fetchJsonWithRetry<AladinSearchResponse | null>(ALADIN, url);
    logAladinError(data);
    const item = data?.item?.[0];
    if (!item) return null;

    return {
      title: item.title ?? "",
      author: item.author ?? "",
      publisher: item.publisher ?? "",
      totalPages: item.subInfo?.itemPage ?? 0,
      isbn13: item.isbn13 ?? "",
      cover: item.cover ?? "",
      category: item.categoryName ?? "",
    };
  }

  private kakaoHeaders(): RequestInit {
    const apiKey = this.config.get("Kakao:RestApiKey");
    if (isNullOrWhiteSpace(apiKey))
      throw new InvalidOperationError("카카오 REST API 키가 설정되지 않았습니다. (환경변수 Kakao__RestApiKey 확인)");
    return { headers: { Authorization: `KakaoAK ${apiKey}` } };
  }

  private getTtbKey(): string {
    const ttbKey = this.config.get("Aladin:TtbKey");
    if (isNullOrWhiteSpace(ttbKey))
      throw new InvalidOperationError("알라딘 TTBKey가 설정되지 않았습니다. (환경변수 Aladin__TtbKey 확인)");
    return ttbKey!;
  }
}
