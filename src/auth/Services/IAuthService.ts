import { AuthResponse } from "../Dtos/Auth/AuthResponse";
import { LoginDto } from "../Dtos/Auth/LoginDto";
import { SignupDto } from "../Dtos/Auth/SignupDto";
import { SocialProfile } from "./GoogleOAuthService";

export interface IAuthService {
  register(dto: SignupDto): Promise<AuthResponse>;
  login(dto: LoginDto): Promise<AuthResponse>;
  findOrCreateSocialUser(profile: SocialProfile): Promise<number>;
  loginById(userId: number): Promise<AuthResponse>;
}
