import { describe, expect, it } from 'vitest';
import { mailerFromEnv, resendMailer } from './index.js';

describe('resendMailer', () => {
  it('posts to Resend with auth, user agent and idempotency key', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const mailer = resendMailer({
      apiKey: 're_test',
      from: 'Dumo <hola@mail.example.com>',
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ id: 'e1' }), { status: 200 });
      }) as typeof fetch,
    });
    await expect(
      mailer.send({
        to: 'a@b.co',
        subject: 's',
        text: 't',
        replyTo: 'r@b.co',
        idempotencyKey: 'k',
      }),
    ).resolves.toEqual({ id: 'e1' });
    const h = calls[0]!.init.headers as Record<string, string>;
    expect(calls[0]!.url).toBe('https://api.resend.com/emails');
    expect(h.authorization).toBe('Bearer re_test');
    expect(h['user-agent']).toBeTruthy();
    expect(h['idempotency-key']).toBe('k');
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ reply_to: 'r@b.co' });
  });

  it('is off without key or domain', () => {
    expect(mailerFromEnv({ RESEND_API_KEY: 'x' })).toBeNull();
  });
});
