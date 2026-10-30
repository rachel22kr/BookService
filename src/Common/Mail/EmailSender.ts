import { Resend } from "resend";
import { IConfiguration } from "../Configuration";

// 메일 발송 (Resend)
// Resend__ApiKey가 없으면 실제로 보내지 않고 콘솔에 출력 (로컬 개발용)

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface IEmailSender {
  send(message: EmailMessage): Promise<void>;
}

export function createEmailSender(config: IConfiguration): IEmailSender {
  const apiKey = config.get("Resend:ApiKey");
  const from = config.get("Resend:From") ?? "Sync <onboarding@resend.dev>";

  if (!apiKey) {
    console.warn("Resend__ApiKey가 설정되지 않아 메일을 실제로 보내지 않고 콘솔에 출력합니다.");
    return {
      async send(message) {
        console.log(`[메일 미발송] to=${message.to} subject=${message.subject}\n${message.text}`);
      },
    };
  }

  const resend = new Resend(apiKey);
  return {
    async send(message) {
      const { error } = await resend.emails.send({ from, ...message });
      if (error) throw new Error(`메일 발송에 실패했습니다: ${error.message}`);
    },
  };
}
