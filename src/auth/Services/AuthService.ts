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
import { EmailVerificationService, normalizeEmail } from "./EmailVerificationService";
import { SocialProfile } from "./GoogleOAuthService";

export class AuthService implements IAuthService {
  constructor(
    private readonly db: AppDbContext,
    private readonly config: IConfiguration,
    private readonly emailVerification: EmailVerificationService
  ) {}

  async register(dto: SignupDto): Promise<AuthResponse> {
    if (dto.password !== dto.passwordConfirm)
      throw new BadHttpRequestError("비밀번호 확인이 일치하지 않습니다.");

    const email = normalizeEmail(dto.email);

    const existing = await this.db.query(`SELECT 1 FROM "Users" WHERE LOWER("Email") = $1 LIMIT 1`, [email]);
    if ((existing.rowCount ?? 0) > 0)
      throw new InvalidOperationError("이미 가입된 이메일입니다.");

    if (!(await this.emailVerification.isVerified(email)))
      throw new BadHttpRequestError("이메일 인증이 필요합니다. 인증코드를 받아 인증을 완료해주세요.");

    const result = await this.db.query<User>(
      `INSERT INTO "Users" ("Name", "Email", "PasswordHash", "EmailVerified", "CreatedAt")
       VALUES ($1, $2, $3, TRUE, $4)
       RETURNING ${USER_COLUMNS}`,
      [dto.name, email, bcrypt.hashSync(dto.password, 10), new Date()]
    );
    const user = result.rows[0];
    await this.emailVerification.consume(email);

    return this.buildAuthResponse(user);
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const result = await this.db.query<User>(
      `SELECT ${USER_COLUMNS} FROM "Users" WHERE LOWER("Email") = $1 LIMIT 1`,
      [normalizeEmail(dto.email)]
    );
    const user = result.rows[0];

    // 소셜 전용 계정(비밀번호 없음)도 같은 메시지로 거절
    if (!user || !user.passwordHash || !bcrypt.compareSync(dto.password, user.passwordHash))
      throw new UnauthorizedAccessError("이메일 또는 비밀번호가 올바르지 않습니다.");

    return this.buildAuthResponse(user);
  }

  // 소셜 로그인: 연결된 계정 → 같은 이메일 계정에 연결 → 신규 가입 순서
  async findOrCreateSocialUser(profile: SocialProfile): Promise<number> {
    const linked = await this.db.query<{ userId: number }>(
      `SELECT "UserId" AS "userId" FROM "UserLogins" WHERE "Provider" = $1 AND "ProviderUserId" = $2 LIMIT 1`,
      [profile.provider, profile.providerUserId]
    );
    if (linked.rows[0]) return linked.rows[0].userId;

    // 제공자가 이메일 소유를 확인하지 않았다면 기존 계정에 연결하지 않음 (계정 탈취 방지)
    if (!profile.emailVerified)
      throw new UnauthorizedAccessError("이메일 인증이 완료된 소셜 계정만 사용할 수 있습니다.");

    const email = normalizeEmail(profile.email);
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const existing = await client.query<{ id: number }>(
        `SELECT "Id" AS id FROM "Users" WHERE LOWER("Email") = $1 ORDER BY "Id" LIMIT 1 FOR UPDATE`,
        [email]
      );
      let userId = existing.rows[0]?.id;
      if (userId === undefined) {
        const created = await client.query<{ id: number }>(
          `INSERT INTO "Users" ("Name", "Email", "PasswordHash", "EmailVerified", "CreatedAt")
           VALUES ($1, $2, NULL, TRUE, $3) RETURNING "Id" AS id`,
          [profile.name, email, new Date()]
        );
        userId = created.rows[0].id;
      } else {
        await client.query(`UPDATE "Users" SET "EmailVerified" = TRUE WHERE "Id" = $1`, [userId]);
      }
      await client.query(
        `INSERT INTO "UserLogins" ("UserId", "Provider", "ProviderUserId", "CreatedAt") VALUES ($1, $2, $3, $4)`,
        [userId, profile.provider, profile.providerUserId, new Date()]
      );
      await client.query("COMMIT");
      return userId;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async loginById(userId: number): Promise<AuthResponse> {
    const result = await this.db.query<User>(`SELECT ${USER_COLUMNS} FROM "Users" WHERE "Id" = $1`, [userId]);
    const user = result.rows[0];
    if (!user) throw new UnauthorizedAccessError("사용자를 찾을 수 없습니다.");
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
