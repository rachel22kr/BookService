import { Schema } from "../../../Common/Http/ModelBinding";

export interface LoginDto {
  email: string;
  password: string;
}

export const LoginDtoSchema: Schema = { email: "string", password: "string" };
export const LoginDtoDefaults: LoginDto = { email: "", password: "" };
