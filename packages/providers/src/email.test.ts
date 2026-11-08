import { describe, expect, it, vi } from 'vitest';
import { createSmtpEmailSender, type MailTransport } from './email.js';

function fakeTransport(sendMail = vi.fn(async () => ({}))) {
  return { transport: { sendMail } as MailTransport, sendMail };
}

describe('SMTP email sender', () => {
  it('maps the message onto the configured from address', async () => {
    const { transport, sendMail } = fakeTransport();
    const sender = createSmtpEmailSender(
      'smtp://localhost:2525',
      'flea-market@example.com',
      transport,
    );
    await sender.send({
      to: 'buyer@example.com',
      subject: 'Your claim code',
      text: 'Your claim code is 123456.',
    });
    expect(sendMail).toHaveBeenCalledWith({
      from: 'flea-market@example.com',
      to: 'buyer@example.com',
      subject: 'Your claim code',
      text: 'Your claim code is 123456.',
    });
  });

  it('propagates transport failures to the caller', async () => {
    const { transport } = fakeTransport(
      vi.fn(async () => {
        throw new Error('connection refused');
      }),
    );
    const sender = createSmtpEmailSender(
      'smtp://localhost:2525',
      'flea-market@example.com',
      transport,
    );
    await expect(
      sender.send({ to: 'buyer@example.com', subject: 's', text: 't' }),
    ).rejects.toThrow('connection refused');
  });
});
