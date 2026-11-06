import { Schema } from "../../Common/Http/ModelBinding";

// 검색 결과에는 bookId가 없으므로 ISBN13으로 좋아요
export interface LikeBookDto {
  isbn13: string;
}

export const LikeBookDtoSchema: Schema = { isbn13: "string" };
export const LikeBookDtoDefaults: LikeBookDto = { isbn13: "" };
