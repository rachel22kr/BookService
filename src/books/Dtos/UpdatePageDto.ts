import { Schema } from "../../Common/Http/ModelBinding";

export interface UpdatePageDto {
  currentPage: number;
}

export const UpdatePageDtoSchema: Schema = { currentPage: "int" };
export const UpdatePageDtoDefaults: UpdatePageDto = { currentPage: 0 };
