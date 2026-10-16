import { Schema } from "../../../Common/Http/ModelBinding";

export interface SignupDto {
  name: string;
  email: string;
  password: string;
  passwordConfirm: string;
}

export const SignupDtoSchema: Schema = {
  name: "string",
  email: "string",
  password: "string",
  passwordConfirm: "string",
};
export const SignupDtoDefaults: SignupDto = { name: "", email: "", password: "", passwordConfirm: "" };
