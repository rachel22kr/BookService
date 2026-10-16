import { Schema } from "../../Common/Http/ModelBinding";

export interface CreateReviewDto {
  bookId: number;
  page: number;
  content: string;
}

export const CreateReviewDtoSchema: Schema = { bookId: "int", page: "int", content: "string" };
export const CreateReviewDtoDefaults: CreateReviewDto = { bookId: 0, page: 0, content: "" };
