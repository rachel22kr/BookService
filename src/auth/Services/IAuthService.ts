import { AuthResponse } from "../Dtos/Auth/AuthResponse";
import { SocialProfile } from "./GoogleOAuthService";

export interface IAuthService {
  findOrCreateSocialUser(profile: SocialProfile): Promise<number>;
  loginById(userId: number): Promise<AuthResponse>;
}
