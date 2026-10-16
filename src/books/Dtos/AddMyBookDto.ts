import { Schema } from "../../Common/Http/ModelBinding";

export interface AddMyBookDto {
  isbn13: string;
}

export const AddMyBookDtoSchema: Schema = { isbn13: "string" };
export const AddMyBookDtoDefaults: AddMyBookDto = { isbn13: "" };
