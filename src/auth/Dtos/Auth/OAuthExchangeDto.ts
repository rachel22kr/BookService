import { Schema } from "../../../Common/Http/ModelBinding";

export interface OAuthExchangeDto {
  code: string;
}

export const OAuthExchangeDtoSchema: Schema = { code: "string" };
export const OAuthExchangeDtoDefaults: OAuthExchangeDto = { code: "" };
