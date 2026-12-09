import { z } from 'zod';
import { MAX_EXCERPT_WORDS, wordCount, type VerifyResult } from '@autonoma/integration-research';
import { newId } from '@autonoma/shared';
import type { ToolContext } from '../types.js';

export const SourceInput = z.strictObject({
  url: z.url({ protocol: /^https?$/ }).max(2000),
  title: z.string().min(3).max(300).describe('Título exacto de la página tal como aparece.'),
  publisher: z.string().min(2).max(120).optional(),
  excerpt: z
    .string()
    .min(3)
    .max(300)
    .refine((s) => wordCount(s) <= MAX_EXCERPT_WORDS, {
      message: `excerpt must be at most ${MAX_EXCERPT_WORDS} words`,
    })
    .optional()
    .describe(`Cita textual breve (máximo ${MAX_EXCERPT_WORDS} palabras).`),
  reliability: z.enum(['official', 'reputable', 'unknown']).default('unknown'),
});
export type SourceInput = z.infer<typeof SourceInput>;

/** Sources verified this recently are not fetched again. */
const REUSE_VERIFIED_DAYS = 7;

/** Strips the fragment; everything else (query included) identifies the page. */
export function normalizeUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = '';
  return u.toString();
}

export interface StoredSource {
  id: string;
  url: string;
  verify_status: string | null;
  detail: string | null;
  page_title: string | null;
}

/**
 * Verifies (unless recently verified) and upserts sources by normalized URL. Returns every
 * input URL's stored row with the verifier's verdict, keyed by normalized URL.
 */
export async function upsertSources(
  ctx: ToolContext,
  sources: readonly SourceInput[],
): Promise<Map<string, StoredSource>> {
  const byUrl = new Map<string, SourceInput>();
  for (const s of sources) {
    const url = normalizeUrl(s.url);
    if (!byUrl.has(url)) byUrl.set(url, { ...s, url });
  }
  const urls = [...byUrl.keys()];
  if (!urls.length) return new Map();
  const fresh = await ctx.sql<{ url: string }[]>`
    select url from sources
    where url = any(${urls}) and verify_status = 'verified'
      and verified_at > now() - make_interval(days => ${REUSE_VERIFIED_DAYS})`;
  const reuse = new Set(fresh.map((r) => r.url));
  const toVerify = urls.filter((u) => !reuse.has(u));
  const results = new Map<string, VerifyResult>();
  const verified = await ctx.services.verifySources(
    toVerify.map((u) => ({ url: u, title: byUrl.get(u)!.title })),
  );
  toVerify.forEach((u, i) => results.set(u, verified[i]!));

  for (const url of toVerify) {
    const s = byUrl.get(url)!;
    const r = results.get(url)!;
    await ctx.sql`
      insert into sources (id, url, title, publisher, retrieved_at, content_hash, reliability, excerpt,
                           verify_status, http_status, fetched_title, verified_at)
      values (${newId()}, ${url}, ${s.title}, ${s.publisher ?? null}, now(), ${r.contentHash},
              ${s.reliability}, ${s.excerpt ?? null}, ${r.status}, ${r.httpStatus}, ${r.fetchedTitle}, now())
      on conflict (url) do update set
        title = excluded.title,
        publisher = coalesce(excluded.publisher, sources.publisher),
        retrieved_at = excluded.retrieved_at,
        content_hash = coalesce(excluded.content_hash, sources.content_hash),
        reliability = excluded.reliability,
        excerpt = coalesce(excluded.excerpt, sources.excerpt),
        verify_status = excluded.verify_status,
        http_status = excluded.http_status,
        fetched_title = excluded.fetched_title,
        verified_at = excluded.verified_at`;
  }
  for (const url of reuse) {
    const s = byUrl.get(url)!;
    await ctx.sql`
      update sources set excerpt = coalesce(${s.excerpt ?? null}, excerpt),
                         publisher = coalesce(${s.publisher ?? null}, publisher)
      where url = ${url}`;
  }
  const rows = await ctx.sql<{ id: string; url: string; verify_status: string | null }[]>`
    select id, url, verify_status from sources where url = any(${urls})`;
  return new Map(
    rows.map((r) => {
      const v = results.get(r.url);
      return [r.url, { ...r, detail: v?.detail ?? null, page_title: v?.fetchedTitle ?? null }];
    }),
  );
}
