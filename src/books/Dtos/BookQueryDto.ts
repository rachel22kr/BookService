import { Schema } from "../../Common/Http/ModelBinding";

export interface BookQueryDto {
  searchKeyword: string | null;   // 검색어 (없으면 전체 조회, null 허용)
  sortBy: string;                 // 정렬 기준: latest-최신순
}

export const BookQueryDtoSchema: Schema = { searchKeyword: "string?", sortBy: "string?" };
export const BookQueryDtoDefaults: BookQueryDto = { searchKeyword: null, sortBy: "latest" };
