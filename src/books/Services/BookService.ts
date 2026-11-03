import { AppDbContext } from "../../Data/AppDbContext";
import { IConfiguration } from "../../Common/Configuration";
import { InvalidOperationError } from "../../Common/Http/Errors";
import { fetchJsonWithRetry } from "../../Common/Http/ExternalHttp";
import { InputValidator, isNullOrWhiteSpace } from "../../Common/Validators/InputValidator";
import { AladinSearchResponse } from "../Dtos/Aladin/AladinSearchResponse";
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
    };
  }

  private getTtbKey(): string {
    const ttbKey = this.config.get("Aladin:TtbKey");
    if (isNullOrWhiteSpace(ttbKey))
      throw new InvalidOperationError("알라딘 TTBKey가 설정되지 않았습니다. (환경변수 Aladin__TtbKey 확인)");
    return ttbKey!;
  }
}
