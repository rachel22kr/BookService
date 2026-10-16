export interface AuthResponse {
  user: UserDto;
  accessToken: string;
}

export interface UserDto {
  id: number;
  name: string;
  email: string;
  createdAt: Date;
}
