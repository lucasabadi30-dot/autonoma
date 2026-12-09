import { z } from 'zod';
import { MAX_EXCERPT_WORDS } from '@autonoma/integration-research';
import { newId } from '@autonoma/shared';
import { defineTool, ToolInputError, type ToolContext } from '../types.js';
import { normalizeUrl, SourceInput, upsertSources } from './source-store.js';

export { normalizeUrl } from './source-store.js';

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

const Finding = z.strictObject({
  kind: z.enum(FINDING_KINDS),
  title: z.string().min(5).max(200),
  summary: z.string().min(20).max(1200).describe('Con tus palabras, no texto copiado.'),
  data: z
    .record(z.string(), z.union([z.string().max(500), z.number(), z.boolean()]))
    .default({})
    .describe('Datos concretos: precios (con moneda), cantidades, fechas, nombres.'),
  sources: z.array(SourceInput).min(1).max(4),
});

interface RunRow {
  id: string;
  agent: string | null;
  status: string;
  market: string;
}

/** Load a research run opened with research_start_run; only its own agent may write to it. */
export async function loadOwnRun(
  ctx: ToolContext,
  runRef: string,
  market: string,
): Promise<RunRow> {
  const [run] = await ctx.sql<RunRow[]>`
    select id, agent, status, market from research_runs where run_ref = ${runRef}`;
  if (!run) throw new ToolInputError(`unknown run_ref ${runRef}: call research_start_run first`);
  if (run.agent !== ctx.caller.agent)
    throw new ToolInputError(`run_ref ${runRef} belongs to another agent`);
  if (run.market !== market)
    throw new ToolInputError(`run_ref ${runRef} is a ${run.market} run, not ${market}`);
  return run;
}

export const researchSaveFindings = defineTool({
  name: 'research_save_findings',
  description:
    'Guarda hallazgos de investigación con sus fuentes. Cada URL se verifica automáticamente (existe y el título coincide); ' +
    'sólo se guardan los hallazgos con al menos una fuente verificada. La respuesta dice qué se aceptó, qué se rechazó y por qué. ' +
    `Extractos de ${MAX_EXCERPT_WORDS} palabras como máximo. Usá el run_ref que te dio research_start_run.`,
  effect: 'internal',
  input: z.strictObject({
    run_ref: RunRef,
    market: z.enum(MARKETS),
    findings: z.array(Finding).min(1).max(12),
  }),
  handler: async (ctx, input) => {
    const run = await loadOwnRun(ctx, input.run_ref, input.market);
    if (run.status !== 'running')
      throw new ToolInputError(`run ${input.run_ref} was already submitted (${run.status})`);

    const srcByUrl = await upsertSources(
      ctx,
      input.findings.flatMap((f) => f.sources),
    );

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
            return {
              url: s.url,
              status: s.verify_status ?? 'unknown',
              detail: s.detail,
              page_title: s.page_title,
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
