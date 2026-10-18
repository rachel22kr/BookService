export interface User {
  id: number;
  name: string;
  email: string;
  passwordHash: string | null; // 소셜 전용 계정은 null
  emailVerified: boolean;
  createdAt: Date;
}
