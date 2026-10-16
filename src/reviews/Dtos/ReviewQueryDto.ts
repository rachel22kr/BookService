import { Schema } from "../../Common/Http/ModelBinding";

// 한줄평 조회 입력 - 어떤 책의, 현재 몇 페이지까지 읽었는지
export interface ReviewQueryDto {
  bookId: number;
  currentPage: number;
}

export const ReviewQueryDtoSchema: Schema = { bookId: "int", currentPage: "int" };
export const ReviewQueryDtoDefaults: ReviewQueryDto = { bookId: 0, currentPage: 0 };
