import { z } from 'zod';
import { MAX_EXCERPT_WORDS, wordCount, type VerifyResult } from '@autonoma/integration-research';
import { newId } from '@autonoma/shared';
import { defineTool, ToolInputError, type ToolContext } from '../types.js';

export const MARKETS = ['US', 'AR'] as const;
export const RUN_KINDS = ['trend_scan', 'niche_deep_dive', 'competitor_scan', 'ad_scan'] as const;
export const FINDING_KINDS = [
  'trend',
  'product_seen',
  'pain_point',
  'price_point',
  'ad_pattern',
  'competitor',
] as const;

export const RunRef = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{6,118}[a-z0-9]$/, 'kebab-case, 8–120 chars');

const Source = z.strictObject({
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

const Finding = z.strictObject({
  kind: z.enum(FINDING_KINDS),
  title: z.string().min(5).max(200),
  summary: z.string().min(20).max(1200).describe('Con tus palabras, no texto copiado.'),
  data: z
    .record(z.string(), z.union([z.string().max(500), z.number(), z.boolean()]))
    .default({})
    .describe('Datos concretos: precios (con moneda), cantidades, fechas, nombres.'),
  sources: z.array(Source).min(1).max(4),
});

/** Sources verified this recently are not fetched again. */
const REUSE_VERIFIED_DAYS = 7;

/** Strips the fragment; everything else (query included) identifies the page. */
export function normalizeUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = '';
  return u.toString();
}

interface RunRow {
  id: string;
  agent: string | null;
  status: string;
  market: string;
}

/** Create the research run on first use (by run_ref) or load it; only its own agent may write. */
export async function ensureRun(
  ctx: ToolContext,
  runRef: string,
  kind: string,
  market: string,
): Promise<RunRow> {
  await ctx.sql`
    insert into research_runs (id, kind, market, status, run_ref, agent, started_at)
    values (${newId()}, ${kind}, ${market}, 'running', ${runRef}, ${ctx.caller.agent}, now())
    on conflict (run_ref) where run_ref is not null do nothing`;
  const [run] = await ctx.sql<RunRow[]>`
    select id, agent, status, market from research_runs where run_ref = ${runRef}`;
  if (!run) throw new Error(`research run ${runRef} vanished`);
  if (run.agent !== ctx.caller.agent)
    throw new ToolInputError(`run_ref ${runRef} belongs to another agent`);
  if (run.market !== market)
    throw new ToolInputError(`run_ref ${runRef} is a ${run.market} run, not ${market}`);
  return run;
}

interface SourceRow {
  id: string;
  url: string;
  verify_status: string | null;
}

export const researchSaveFindings = defineTool({
  name: 'research_save_findings',
  description:
    'Guarda hallazgos de investigación con sus fuentes. Cada URL se verifica automáticamente (existe y el título coincide); ' +
    'sólo se guardan los hallazgos con al menos una fuente verificada. La respuesta dice qué se aceptó, qué se rechazó y por qué. ' +
    `Extractos de ${MAX_EXCERPT_WORDS} palabras como máximo. Usá el mismo run_ref en toda la corrida.`,
  effect: 'internal',
  input: z.strictObject({
    run_ref: RunRef,
    run_kind: z.enum(RUN_KINDS),
    market: z.enum(MARKETS),
    findings: z.array(Finding).min(1).max(12),
  }),
  handler: async (ctx, input) => {
    const run = await ensureRun(ctx, input.run_ref, input.run_kind, input.market);
    if (run.status !== 'running')
      throw new ToolInputError(`run ${input.run_ref} was already submitted (${run.status})`);

    // Unique sources of this call, by normalized URL.
    const byUrl = new Map<string, z.infer<typeof Source>>();
    for (const f of input.findings)
      for (const s of f.sources) {
        const url = normalizeUrl(s.url);
        if (!byUrl.has(url)) byUrl.set(url, { ...s, url });
      }
    const urls = [...byUrl.keys()];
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
    const rows = await ctx.sql<SourceRow[]>`
      select id, url, verify_status from sources where url = any(${urls})`;
    const srcByUrl = new Map(rows.map((r) => [r.url, r]));

    const accepted: { title: string; finding_id: string; verified_sources: number }[] = [];
    const rejected: {
      title: string;
      reason: string;
      sources: { url: string; status: string; detail: string | null; page_title: string | null }[];
    }[] = [];
    for (const f of input.findings) {
      const srcs = f.sources.map((s) => srcByUrl.get(normalizeUrl(s.url))!);
      const ok = srcs.filter((s) => s.verify_status === 'verified');
      if (ok.length === 0) {
        rejected.push({
          title: f.title,
          reason:
            'ninguna fuente verificada: agregá una fuente cuya página exista y cuyo título coincida',
          sources: srcs.map((s) => {
            const r = results.get(s.url);
            return {
              url: s.url,
              status: s.verify_status ?? 'unknown',
              detail: r?.detail ?? null,
              page_title: r?.fetchedTitle ?? null,
            };
          }),
        });
        continue;
      }
      // Keep verified and "exists but not comparable" sources; drop mismatches and dead links.
      const keep = srcs.filter(
        (s) => s.verify_status === 'verified' || s.verify_status === 'blocked',
      );
      const id = newId();
      const data = { summary: f.summary, ...f.data };
      const [row] = await ctx.sql<{ id: string }[]>`
        insert into research_findings (id, research_run_id, kind, market, title, data, source_ids)
        values (${id}, ${run.id}, ${f.kind}, ${input.market}, ${f.title},
                ${ctx.sql.json(data as never)}, ${keep.map((s) => s.id)})
        on conflict (research_run_id, kind, title) do update set
          data = excluded.data, source_ids = excluded.source_ids
        returning id`;
      accepted.push({ title: f.title, finding_id: row!.id, verified_sources: ok.length });
    }

    const [count] = await ctx.sql<{ n: number }[]>`
      select count(*)::int as n from research_findings where research_run_id = ${run.id}`;
    return {
      data: {
        research_run_id: run.id,
        accepted,
        rejected,
        findings_in_run: count?.n ?? 0,
      },
      verified: true,
      verification:
        'sources fetched and title-checked by the verifier; findings read back by research_run_id',
    };
  },
});
