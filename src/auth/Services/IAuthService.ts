import { AuthResponse } from "../Dtos/Auth/AuthResponse";
import { LoginDto } from "../Dtos/Auth/LoginDto";
import { SignupDto } from "../Dtos/Auth/SignupDto";

export interface IAuthService {
  register(dto: SignupDto): Promise<AuthResponse>;
  login(dto: LoginDto): Promise<AuthResponse>;
}
