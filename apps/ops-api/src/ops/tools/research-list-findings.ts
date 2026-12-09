import { z } from 'zod';
import { defineTool, ToolInputError } from '../types.js';
import { MARKETS, RunRef } from './research-save-findings.js';

interface Row {
  id: string;
  run_ref: string;
  kind: string;
  market: string;
  title: string;
  data: Record<string, unknown>;
  sources: { id: string; url: string; title: string | null; status: string | null }[];
  created_at: Date;
}

/**
 * Findings with their ids and sources, from one run or the latest completed runs of a market.
 * The analyst cites these ids as evidence; the AR researcher reads the US run first.
 */
export const researchListFindings = defineTool({
  name: 'research_list_findings',
  description:
    'Lista hallazgos (con id, datos y fuentes con su estado de verificación) de una corrida (run_ref) o de las corridas completas recientes de un mercado.',
  effect: 'read',
  input: z
    .strictObject({
      run_ref: RunRef.optional(),
      market: z.enum(MARKETS).optional(),
      since_hours: z
        .int()
        .min(1)
        .max(24 * 14)
        .default(36),
      limit: z.int().min(1).max(80).default(60),
    })
    .refine((i) => i.run_ref || i.market, { message: 'give run_ref or market' }),
  handler: async (ctx, input) => {
    if (input.run_ref) {
      const [r] = await ctx.sql`select 1 from research_runs where run_ref = ${input.run_ref}`;
      if (!r) throw new ToolInputError(`unknown run_ref ${input.run_ref}`);
    }
    const rows = await ctx.sql<Row[]>`
      select f.id::text, r.run_ref, f.kind, f.market, f.title, f.data, f.created_at,
             coalesce((select json_agg(json_build_object('id', s.id, 'url', s.url, 'title', s.title,
                                                         'status', s.verify_status))
                       from sources s where s.id = any(f.source_ids)), '[]'::json) as sources
      from research_findings f join research_runs r on r.id = f.research_run_id
      where ${
        input.run_ref
          ? ctx.sql`r.run_ref = ${input.run_ref}`
          : ctx.sql`r.market = ${input.market ?? 'US'} and r.status = 'completed'
                    and r.finished_at > now() - make_interval(hours => ${input.since_hours})`
      }
      order by f.created_at desc
      limit ${input.limit}`;
    return {
      data: {
        count: rows.length,
        findings: rows.map((r) => ({
          finding_id: r.id,
          run_ref: r.run_ref,
          kind: r.kind,
          market: r.market,
          title: r.title,
          data: r.data,
          sources: r.sources,
        })),
      },
      verified: true,
      verification: 'read from research_findings and sources',
    };
  },
});
