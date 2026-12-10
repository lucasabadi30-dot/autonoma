import { createHmac } from 'node:crypto';

/** Graph/Marketing API version (docs/integrations/meta.md, verified 2026-12-08). */
export const META_API_VERSION = 'v26.0';
const BASE = 'https://graph.facebook.com';

type Fetch = typeof fetch;

export type MetaErrorKind =
  'throttled' | 'verification' | 'permission' | 'invalid' | 'transient' | 'other';

export class MetaError extends Error {
  override name = 'MetaError';
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
    readonly subcode: number | null,
    readonly kind: MetaErrorKind,
    readonly fbtraceId: string | null,
  ) {
    super(message);
  }
}

/** Throttling: 4, 17, 32, 613 and the ads-management family 80000–80014 (BUC rate limits). */
const THROTTLE = new Set([4, 17, 32, 613]);
const VERIFY_RE = /verif|identity|confirm your identity|advertiser|authorization required/i;

export function classify(status: number, code: number | null, message: string): MetaErrorKind {
  if (code !== null && (THROTTLE.has(code) || (code >= 80000 && code <= 80014))) return 'throttled';
  if (VERIFY_RE.test(message)) return 'verification';
  if (code === 10 || code === 200 || code === 190 || (code !== null && code >= 200 && code < 300))
    return 'permission';
  if (status >= 500 || code === 1 || code === 2) return 'transient';
  if (code === 100) return 'invalid';
  return 'other';
}

export interface MetaClientConfig {
  token: string;
  /** Numeric id, with or without the act_ prefix. */
  adAccountId: string;
  /** When set, every call carries appsecret_proof (required if the app enforces it). */
  appSecret?: string | undefined;
  version?: string;
  fetch?: Fetch;
}

export type Params = Record<string, string | number | boolean | object | undefined>;

export class MetaClient {
  readonly account: string;
  private readonly f: Fetch;
  private readonly proof: string | null;
  private readonly version: string;

  constructor(private readonly cfg: MetaClientConfig) {
    const id = cfg.adAccountId.replace(/^act_/, '');
    if (!/^\d{5,25}$/.test(id)) throw new Error('invalid ad account id');
    this.account = `act_${id}`;
    this.f = cfg.fetch ?? fetch;
    this.version = cfg.version ?? META_API_VERSION;
    this.proof = cfg.appSecret
      ? createHmac('sha256', cfg.appSecret).update(cfg.token).digest('hex')
      : null;
  }

  private encode(params: Params): URLSearchParams {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      q.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
    if (this.proof) q.set('appsecret_proof', this.proof);
    return q;
  }

  /** The token goes in the Authorization header, never in the URL (keeps it out of logs). */
  async call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, params: Params = {}): Promise<T> {
    const q = this.encode(params);
    const url = `${BASE}/${this.version}/${path.replace(/^\//, '')}`;
    const res = await this.f(method === 'GET' ? `${url}?${q}` : url, {
      method,
      headers: {
        authorization: `Bearer ${this.cfg.token}`,
        ...(method === 'GET' ? {} : { 'content-type': 'application/x-www-form-urlencoded' }),
      },
      ...(method === 'GET' ? {} : { body: q }),
    });
    const text = await res.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    const err = (body as { error?: Record<string, unknown> } | null)?.error;
    if (!res.ok || err) {
      const code = typeof err?.code === 'number' ? err.code : null;
      const sub = typeof err?.error_subcode === 'number' ? err.error_subcode : null;
      const userMsg = typeof err?.error_user_msg === 'string' ? ` — ${err.error_user_msg}` : '';
      const msg = `${typeof err?.message === 'string' ? err.message : `HTTP ${res.status}`}${userMsg}`;
      throw new MetaError(
        `Meta ${method} ${path.split('?')[0]}: ${msg}`.slice(0, 600),
        res.status,
        code,
        sub,
        classify(res.status, code, msg),
        typeof err?.fbtrace_id === 'string' ? err.fbtrace_id : null,
      );
    }
    return body as T;
  }
}
