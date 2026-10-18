import { Schema } from "../../../Common/Http/ModelBinding";

export interface SendCodeDto {
  email: string;
}

export const SendCodeDtoSchema: Schema = { email: "string" };
export const SendCodeDtoDefaults: SendCodeDto = { email: "" };

export interface VerifyCodeDto {
  email: string;
  code: string;
}

export const VerifyCodeDtoSchema: Schema = { email: "string", code: "string" };
export const VerifyCodeDtoDefaults: VerifyCodeDto = { email: "", code: "" };
