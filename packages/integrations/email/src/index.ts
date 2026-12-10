/**
 * Transactional email through Resend (docs/integrations/resend.md, send API checked 2026-12-10):
 * POST https://api.resend.com/emails, Bearer key, User-Agent required, Idempotency-Key ≤ 256
 * chars kept 24 h, default limit 10 req/s per team.
 */
export const PACKAGE_NAME = '@autonoma/integration-email';
export const RESEND_URL = 'https://api.resend.com/emails';

type Fetch = typeof fetch;

export interface EmailMessage {
  to: string | string[];
  subject: string;
  text: string;
  replyTo?: string;
  idempotencyKey?: string;
}

export interface Mailer {
  send(m: EmailMessage): Promise<{ id: string }>;
}

export class EmailError extends Error {
  override name = 'EmailError';
}

export function resendMailer(opts: { apiKey: string; from: string; fetch?: Fetch }): Mailer {
  const f = opts.fetch ?? fetch;
  return {
    async send(m) {
      const res = await f(RESEND_URL, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${opts.apiKey}`,
          'content-type': 'application/json',
          'user-agent': 'autonoma/1.0',
          ...(m.idempotencyKey ? { 'idempotency-key': m.idempotencyKey.slice(0, 256) } : {}),
        },
        body: JSON.stringify({
          from: opts.from,
          to: m.to,
          subject: m.subject,
          text: m.text,
          ...(m.replyTo ? { reply_to: m.replyTo } : {}),
        }),
      });
      if (!res.ok) throw new EmailError(`Resend HTTP ${res.status}`);
      const j = (await res.json()) as { id?: string };
      if (!j.id) throw new EmailError('Resend response without id');
      return { id: j.id };
    },
  };
}

/** RESEND_API_KEY + HOUSE_DOMAIN (sender on the verified mail.<domain> subdomain). */
export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer | null {
  const apiKey = env.RESEND_API_KEY;
  const domain = env.HOUSE_DOMAIN;
  if (!apiKey || !domain) return null;
  return resendMailer({ apiKey, from: `Dumo <hola@mail.${domain}>` });
}
