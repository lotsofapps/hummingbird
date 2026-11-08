import { createTransport } from 'nodemailer';

export type OutboundEmail = {
  to: string;
  subject: string;
  text: string;
};

export type EmailSender = {
  send(message: OutboundEmail): Promise<void>;
};

export type MailTransport = {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    text: string;
  }): Promise<unknown>;
};

export function createSmtpEmailSender(
  url: string,
  from: string,
  transport: MailTransport = createTransport(url),
): EmailSender {
  return {
    async send(message) {
      await transport.sendMail({
        from,
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
    },
  };
}
