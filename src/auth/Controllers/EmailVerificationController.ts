import { Router } from "express";
import { action, bindBody } from "../../Common/Http/ModelBinding";
import { ExternalServiceError, TooManyRequestsError, errorMessage } from "../../Common/Http/Errors";
import {
  SendCodeDto, SendCodeDtoDefaults, SendCodeDtoSchema,
  VerifyCodeDto, VerifyCodeDtoDefaults, VerifyCodeDtoSchema,
} from "../Dtos/Auth/EmailVerificationDto";
import { EmailVerificationService } from "../Services/EmailVerificationService";

// api/auth/email
export function EmailVerificationController(verificationService: EmailVerificationService): Router {
  const router = Router();

  router.post("/send-code", action(async (req, res) => {
    const dto = bindBody<SendCodeDto>(req, SendCodeDtoSchema, SendCodeDtoDefaults);
    try {
      await verificationService.sendCode(dto.email);
      return res.status(200).json({
        message: "인증코드를 발송했습니다.",
        expiresInSeconds: verificationService.codeTtlSeconds,
      });
    } catch (ex) {
      if (ex instanceof TooManyRequestsError)
        return res.status(429).json({ message: ex.message });
      if (ex instanceof ExternalServiceError)
        return res.status(ex.status).json({ message: ex.message });
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  router.post("/verify", action(async (req, res) => {
    const dto = bindBody<VerifyCodeDto>(req, VerifyCodeDtoSchema, VerifyCodeDtoDefaults);
    try {
      await verificationService.verify(dto.email, dto.code);
      return res.status(200).json({ message: "이메일 인증이 완료되었습니다." });
    } catch (ex) {
      return res.status(400).json({ message: errorMessage(ex) });
    }
  }));

  return router;
}
