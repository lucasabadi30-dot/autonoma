import { createHash } from 'node:crypto';
import { checkPublicUrl, systemResolver, type Resolver } from './net-guard.js';

/**
 * - verified: the page answered 2xx and its title matches the cited title.
 * - title_mismatch: the page exists but its title does not match (possible invented citation).
 * - blocked: the URL exists but we cannot compare (bot wall 401/403/429/451/503, non-HTML).
 * - unreachable: 404/410, other errors, timeouts, DNS failures.
 * - invalid: rejected before fetching (scheme, port, credentials, private address).
 */
export type VerifyStatus = 'verified' | 'title_mismatch' | 'blocked' | 'unreachable' | 'invalid';

export interface VerifyResult {
  url: string;
  status: VerifyStatus;
  httpStatus: number | null;
  fetchedTitle: string | null;
  finalUrl: string | null;
  contentHash: string | null;
  detail: string | null;
}

export interface VerifyOptions {
  fetchImpl?: typeof fetch;
  resolve?: Resolver;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

const USER_AGENT = 'Mozilla/5.0 (compatible; AutonomaSourceVerifier/1.0)';
const BOT_WALL = new Set([401, 403, 405, 406, 429, 451, 503]);

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1));
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function metaContent(html: string, key: string): string | null {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const name = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (name?.toLowerCase() !== key) continue;
    const content = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(tag);
    const v = content?.[1] ?? content?.[2];
    if (v) return v;
  }
  return null;
}

/** Page titles from <title>, og:title and twitter:title (deduplicated, decoded, trimmed). */
export function extractTitles(html: string): string[] {
  const out: string[] = [];
  const t = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  for (const raw of [t, metaContent(html, 'og:title'), metaContent(html, 'twitter:title')]) {
    if (!raw) continue;
    const clean = decodeEntities(raw).replace(/\s+/g, ' ').trim();
    if (clean && !out.includes(clean)) out.push(clean);
  }
  return out;
}

const STOPWORDS = new Set(
  (
    'the and for with from that this your you are how what why when who www com ' +
    'los las del con por para una uno que como sus mas sin sobre entre desde'
  ).split(' '),
);

export function titleTokens(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

/**
 * The cited title matches when at least 60% of its significant words appear in one of the
 * page's titles (sites append "| Brand" or trim long titles, so exact equality is too strict).
 */
export function titlesMatch(claimed: string, pageTitles: readonly string[]): boolean {
  const want = [...new Set(titleTokens(claimed))];
  if (want.length === 0) return false;
  return pageTitles.some((t) => {
    const have = new Set(titleTokens(t));
    const hits = want.filter((w) => have.has(w)).length;
    return hits / want.length >= 0.6;
  });
}

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await reader.cancel().catch(() => undefined);
  const buf = new Uint8Array(Math.min(total, maxBytes));
  let off = 0;
  for (const c of chunks) {
    const n = Math.min(c.byteLength, buf.byteLength - off);
    buf.set(c.subarray(0, n), off);
    off += n;
    if (off >= buf.byteLength) break;
  }
  return buf;
}

function result(
  url: string,
  status: VerifyStatus,
  extra: Partial<VerifyResult> = {},
): VerifyResult {
  return {
    url,
    status,
    httpStatus: null,
    fetchedTitle: null,
    finalUrl: null,
    contentHash: null,
    detail: null,
    ...extra,
  };
}

/**
 * Deterministic check that a cited source exists and is what the agent says it is
 * (§23 Etapa 3: "verificador automático hace HEAD/GET a cada URL y compara título").
 * GET only (many servers answer HEAD wrongly); bounded time, size and redirects; every hop
 * goes through the SSRF guard. Page content is data: it is never interpreted.
 */
export async function verifySource(
  url: string,
  claimedTitle: string,
  opts: VerifyOptions = {},
): Promise<VerifyResult> {
  const doFetch = opts.fetchImpl ?? fetch;
  const resolve = opts.resolve ?? systemResolver;
  const maxRedirects = opts.maxRedirects ?? 5;
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const guard = await checkPublicUrl(current, resolve);
    if (!guard.ok) {
      return guard.reason === 'dns_failed'
        ? result(url, 'unreachable', { detail: 'dns_failed' })
        : result(url, 'invalid', { detail: guard.reason });
    }
    let res: Response;
    try {
      res = await doFetch(guard.url, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'user-agent': USER_AGENT,
          accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'accept-language': 'es-AR,es;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      });
    } catch (e) {
      return result(url, 'unreachable', {
        detail: e instanceof Error ? e.name : 'fetch_failed',
      });
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      await res.body?.cancel().catch(() => undefined);
      if (!loc)
        return result(url, 'unreachable', { httpStatus: res.status, detail: 'no_location' });
      current = new URL(loc, guard.url).toString();
      continue;
    }
    const base = { httpStatus: res.status, finalUrl: guard.url.toString() };
    if (BOT_WALL.has(res.status)) {
      await res.body?.cancel().catch(() => undefined);
      return result(url, 'blocked', { ...base, detail: 'bot_wall' });
    }
    if (res.status < 200 || res.status >= 300) {
      await res.body?.cancel().catch(() => undefined);
      return result(url, 'unreachable', { ...base, detail: `http_${res.status}` });
    }
    const type = res.headers.get('content-type') ?? '';
    if (!/html/i.test(type)) {
      await res.body?.cancel().catch(() => undefined);
      return result(url, 'blocked', { ...base, detail: 'not_html' });
    }
    const bytes = await readCapped(res, opts.maxBytes ?? 512 * 1024);
    const html = new TextDecoder().decode(bytes);
    const titles = extractTitles(html);
    const extra = {
      ...base,
      fetchedTitle: titles[0]?.slice(0, 300) ?? null,
      contentHash: createHash('sha256').update(bytes).digest('hex'),
    };
    if (titles.length === 0) return result(url, 'blocked', { ...extra, detail: 'no_title' });
    return titlesMatch(claimedTitle, titles)
      ? result(url, 'verified', extra)
      : result(url, 'title_mismatch', extra);
  }
  return result(url, 'unreachable', { detail: 'too_many_redirects' });
}

/** Verify many sources with bounded concurrency; same order as the input. */
export async function verifySources(
  items: readonly { url: string; title: string }[],
  opts: VerifyOptions & { concurrency?: number } = {},
): Promise<VerifyResult[]> {
  const out: VerifyResult[] = new Array<VerifyResult>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const it = items[i]!;
      out[i] = await verifySource(it.url, it.title, opts);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(opts.concurrency ?? 6, items.length) }, () => worker()),
  );
  return out;
}
