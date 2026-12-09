import { z } from 'zod';
import { defineTool, ToolInputError } from '../types.js';
import { RunRef } from './research-save-findings.js';

/**
 * opportunity-analyst's final result (§8.1): which opportunities it scored for a research
 * run. Every key must exist (written by opportunity_upsert); an empty list needs a reason.
 */
export const OpportunityResult = z
  .strictObject({
    research_run_ref: RunRef,
    opportunity_keys: z.array(z.string().min(3).max(80)).max(15),
    summary_md: z.string().min(50).max(6000),
    no_opportunity_reason: z.string().min(20).max(2000).optional(),
  })
  .refine((r) => r.opportunity_keys.length > 0 || r.no_opportunity_reason, {
    message: 'opportunity_keys is empty: explain why in no_opportunity_reason',
  });

export const opportunitySubmitResult = defineTool({
  name: 'opportunity_submit_result',
  description:
    'Entrega el resultado final de opportunity-analyst: las oportunidades (por key) que puntuaste para la corrida de investigación. Llamala una sola vez, al terminar.',
  effect: 'internal',
  input: OpportunityResult,
  handler: async (ctx, input) => {
    const [run] = await ctx.sql<{ id: string }[]>`
      select id from research_runs where run_ref = ${input.research_run_ref}`;
    if (!run) throw new ToolInputError(`unknown research_run_ref ${input.research_run_ref}`);
    const keys = [...new Set(input.opportunity_keys)];
    const rows = await ctx.sql<{ key: string; total_score: string }[]>`
      select key, total_score::text from opportunities where key = any(${keys})`;
    const found = new Set(rows.map((r) => r.key));
    const missing = keys.filter((k) => !found.has(k));
    if (missing.length)
      throw new ToolInputError(
        `unknown opportunity keys (upsert them first): ${missing.join(', ')}`,
      );
    return {
      data: {
        research_run_id: run.id,
        opportunities: rows.map((r) => ({ key: r.key, total_score: Number(r.total_score) })),
      },
      verified: true,
      verification: 'opportunity keys and research run read back from the database',
    };
  },
});
