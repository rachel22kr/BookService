import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { AppDbContext, USER_COLUMNS } from "../../Data/AppDbContext";
import { User } from "../../Data/Entities/User";
import { IConfiguration } from "../../Common/Configuration";
import { asciiBytes } from "../../Common/Http/Authentication";
import {
  BadHttpRequestError,
  InvalidOperationError,
  UnauthorizedAccessError,
} from "../../Common/Http/Errors";
import { AuthResponse } from "../Dtos/Auth/AuthResponse";
import { LoginDto } from "../Dtos/Auth/LoginDto";
import { SignupDto } from "../Dtos/Auth/SignupDto";
import { IAuthService } from "./IAuthService";

export class AuthService implements IAuthService {
  constructor(private readonly db: AppDbContext, private readonly config: IConfiguration) {}

  async register(dto: SignupDto): Promise<AuthResponse> {
    if (dto.password !== dto.passwordConfirm)
      throw new BadHttpRequestError("비밀번호 확인이 일치하지 않습니다.");

    const existing = await this.db.query(`SELECT 1 FROM "Users" WHERE "Email" = $1 LIMIT 1`, [dto.email]);
    if ((existing.rowCount ?? 0) > 0)
      throw new InvalidOperationError("이미 가입된 이메일입니다.");

    const result = await this.db.query<User>(
      `INSERT INTO "Users" ("Name", "Email", "PasswordHash", "CreatedAt")
       VALUES ($1, $2, $3, $4)
       RETURNING ${USER_COLUMNS}`,
      [dto.name, dto.email, bcrypt.hashSync(dto.password, 10), new Date()]
    );
    const user = result.rows[0];

    return this.buildAuthResponse(user);
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const result = await this.db.query<User>(
      `SELECT ${USER_COLUMNS} FROM "Users" WHERE "Email" = $1 LIMIT 1`,
      [dto.email]
    );
    const user = result.rows[0];

    if (!user || !bcrypt.compareSync(dto.password, user.passwordHash))
      throw new UnauthorizedAccessError("이메일 또는 비밀번호가 올바르지 않습니다.");

    return this.buildAuthResponse(user);
  }

  private buildAuthResponse(user: User): AuthResponse {
    const key = asciiBytes(this.config.get("Jwt:Key") ?? "default_secret_key_32_chars_long_!!");

    const accessToken = jwt.sign({ sub: String(user.id), email: user.email }, key, {
      algorithm: "HS256",
      expiresIn: "7d",
      notBefore: 0,
    });

    return {
      user: { id: user.id, name: user.name, email: user.email, createdAt: user.createdAt },
      accessToken,
    };
  }
}
