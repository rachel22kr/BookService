import { Schema } from "../../Common/Http/ModelBinding";

// 한줄평 수정 입력 - 페이지와 내용을 함께 보냄 (책은 바꿀 수 없음)
export interface UpdateReviewDto {
  page: number;
  content: string;
  isPrivate?: boolean;
}

export const UpdateReviewDtoSchema: Schema = { page: "int", content: "string", isPrivate: "boolean?" };
export const UpdateReviewDtoDefaults: UpdateReviewDto = { page: 0, content: "" };
