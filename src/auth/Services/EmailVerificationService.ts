import { createHash, randomInt, timingSafeEqual } from "crypto";
import { AppDbContext } from "../../Data/AppDbContext";
import { IEmailSender } from "../../Common/Mail/EmailSender";
import {
  BadHttpRequestError,
  ExternalServiceError,
  InvalidOperationError,
  TooManyRequestsError,
} from "../../Common/Http/Errors";

// 회원가입 전 이메일 인증 (6자리 코드)
// 코드는 해시로만 저장, 5분 만료, 5회 틀리면 무효, 재발송은 60초에 한 번

const CODE_TTL_MINUTES = 5;
const CODE_TTL_MS = CODE_TTL_MINUTES * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_ATTEMPTS = 5;
const VERIFIED_TTL_MS = 30 * 60 * 1000; // 인증 후 이 시간 안에 가입해야 함

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 이메일 비교용 키 (trim + 소문자). Users.Email은 입력한 대소문자 그대로 저장하고 LOWER("Email")과 비교함
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashCode(email: string, code: string): string {
  return createHash("sha256").update(`${email}:${code}`).digest("hex");
}

interface VerificationRow {
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  lastSentAt: Date;
  verifiedAt: Date | null;
}

export class EmailVerificationService {
  constructor(private readonly db: AppDbContext, private readonly emailSender: IEmailSender) {}

  readonly codeTtlSeconds = CODE_TTL_MS / 1000;

  async sendCode(rawEmail: string): Promise<void> {
    const email = normalizeEmail(rawEmail);
    if (!EMAIL_PATTERN.test(email))
      throw new BadHttpRequestError("올바른 이메일 형식이 아닙니다.");

    const existing = await this.db.query(`SELECT 1 FROM "Users" WHERE LOWER("Email") = $1 LIMIT 1`, [email]);
    if ((existing.rowCount ?? 0) > 0)
      throw new InvalidOperationError("이미 가입된 이메일입니다.");

    const row = await this.find(email);
    const now = Date.now();
    if (row && now - row.lastSentAt.getTime() < RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((RESEND_COOLDOWN_MS - (now - row.lastSentAt.getTime())) / 1000);
      throw new TooManyRequestsError(`${wait}초 후에 다시 요청해주세요.`);
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    await this.db.query(
      `INSERT INTO "EmailVerifications" ("Email", "CodeHash", "Attempts", "ExpiresAt", "LastSentAt", "VerifiedAt")
       VALUES ($1, $2, 0, $3, $4, NULL)
       ON CONFLICT ("Email") DO UPDATE SET
         "CodeHash" = EXCLUDED."CodeHash", "Attempts" = 0, "ExpiresAt" = EXCLUDED."ExpiresAt",
         "LastSentAt" = EXCLUDED."LastSentAt", "VerifiedAt" = NULL`,
      [email, hashCode(email, code), new Date(now + CODE_TTL_MS), new Date(now)]
    );

    try {
      await this.emailSender.send({
        to: email,
        subject: "[Sync] 이메일 인증코드",
        text: `Sync 회원가입 인증코드: ${code}\n\n${CODE_TTL_MINUTES}분 안에 입력해주세요. 본인이 요청하지 않았다면 이 메일을 무시하세요.`,
        html: `<p>Sync 회원가입 인증코드입니다.</p>
<p style="font-size:24px;font-weight:bold;letter-spacing:4px">${code}</p>
<p>${CODE_TTL_MINUTES}분 안에 입력해주세요. 본인이 요청하지 않았다면 이 메일을 무시하세요.</p>`,
      });
    } catch (err) {
      // 발송 실패 시 재발송 대기 없이 바로 다시 요청할 수 있게 함
      await this.db.query(`DELETE FROM "EmailVerifications" WHERE "Email" = $1`, [email]);
      // 원인(Resend 오류 등)은 서버 로그에만 남기고, 사용자에게는 정리된 메시지로 502
      console.error(`[메일 발송 실패] to=${email}`, err);
      throw new ExternalServiceError("인증 메일을 보내지 못했습니다. 잠시 후 다시 시도하거나 Google 로그인을 이용해주세요.");
    }
  }

  async verify(rawEmail: string, rawCode: string): Promise<void> {
    const email = normalizeEmail(rawEmail);
    const code = rawCode.trim();

    // 시도 횟수를 먼저 올려서 동시 요청으로 제한을 우회하지 못하게 함
    const result = await this.db.query<{ codeHash: string; attempts: number; verifiedAt: Date | null }>(
      `UPDATE "EmailVerifications" SET "Attempts" = "Attempts" + 1
       WHERE "Email" = $1 AND "ExpiresAt" > $2 AND "Attempts" < $3 AND "VerifiedAt" IS NULL
       RETURNING "CodeHash" AS "codeHash", "Attempts" AS attempts, "VerifiedAt" AS "verifiedAt"`,
      [email, new Date(), MAX_ATTEMPTS]
    );
    const row = result.rows[0];

    if (!row) {
      const current = await this.find(email);
      if (current?.verifiedAt) return; // 이미 인증됨
      if (current && current.expiresAt.getTime() > Date.now())
        throw new BadHttpRequestError("인증 시도 횟수를 초과했습니다. 인증코드를 다시 요청해주세요.");
      throw new BadHttpRequestError("인증코드가 만료되었거나 존재하지 않습니다. 인증코드를 다시 요청해주세요.");
    }

    const expected = Buffer.from(row.codeHash, "hex");
    const actual = Buffer.from(hashCode(email, code), "hex");
    if (!timingSafeEqual(expected, actual)) {
      const left = MAX_ATTEMPTS - row.attempts;
      throw new BadHttpRequestError(
        left > 0
          ? `인증코드가 올바르지 않습니다. (남은 시도 ${left}회)`
          : "인증 시도 횟수를 초과했습니다. 인증코드를 다시 요청해주세요."
      );
    }

    await this.db.query(`UPDATE "EmailVerifications" SET "VerifiedAt" = $2 WHERE "Email" = $1`, [email, new Date()]);
  }

  async isVerified(rawEmail: string): Promise<boolean> {
    const row = await this.find(normalizeEmail(rawEmail));
    return !!row?.verifiedAt && Date.now() - row.verifiedAt.getTime() < VERIFIED_TTL_MS;
  }

  // 가입 완료 후 인증 기록 삭제
  async consume(rawEmail: string): Promise<void> {
    await this.db.query(`DELETE FROM "EmailVerifications" WHERE "Email" = $1`, [normalizeEmail(rawEmail)]);
  }

  private async find(email: string): Promise<VerificationRow | undefined> {
    const result = await this.db.query<VerificationRow>(
      `SELECT "CodeHash" AS "codeHash", "Attempts" AS attempts, "ExpiresAt" AS "expiresAt",
              "LastSentAt" AS "lastSentAt", "VerifiedAt" AS "verifiedAt"
       FROM "EmailVerifications" WHERE "Email" = $1 LIMIT 1`,
      [email]
    );
    return result.rows[0];
  }
}
