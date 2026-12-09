import { z } from 'zod';
import { defineTool, ToolInputError } from '../types.js';
import { MARKETS, RunRef } from './research-save-findings.js';

/**
 * market-researcher's final result (§8.1). Closes the research run; the counts come from the
 * database (findings with ≥ 1 verified source), never from what the agent claims.
 */
export const ResearchResult = z.strictObject({
  run_ref: RunRef,
  market: z.enum(MARKETS),
  summary_md: z.string().min(50).max(6000),
  themes: z.array(z.string().min(3).max(120)).max(10).default([]),
});

export const researchSubmitResult = defineTool({
  name: 'research_submit_result',
  description:
    'Entrega el resultado final de market-researcher: cierra la corrida (run_ref) con un resumen. Llamala una sola vez, al terminar.',
  effect: 'internal',
  input: ResearchResult,
  handler: async (ctx, input) => {
    const [run] = await ctx.sql<{ id: string; agent: string; status: string; market: string }[]>`
      select id, agent, status, market from research_runs where run_ref = ${input.run_ref}`;
    if (!run || run.agent !== ctx.caller.agent)
      throw new ToolInputError(`no research run ${input.run_ref} of yours: save findings first`);
    if (run.market !== input.market)
      throw new ToolInputError(`run ${input.run_ref} is a ${run.market} run`);
    const [c] = await ctx.sql<{ n: number; sources: number }[]>`
      select count(distinct f.id)::int as n, count(distinct s.id)::int as sources
      from research_findings f
      join sources s on s.id = any(f.source_ids) and s.verify_status = 'verified'
      where f.research_run_id = ${run.id}`;
    const findings = c?.n ?? 0;
    if (findings === 0) throw new ToolInputError('the run has no findings with a verified source');
    await ctx.sql`
      update research_runs set status = 'completed', summary_md = ${input.summary_md}, finished_at = now()
      where id = ${run.id} and status = 'running'`;
    const [after] = await ctx.sql<{ status: string }[]>`
      select status from research_runs where id = ${run.id}`;
    return {
      data: {
        research_run_id: run.id,
        status: after?.status,
        findings_with_verified_sources: findings,
        verified_sources: c?.sources ?? 0,
      },
      verified: after?.status === 'completed',
      verification: 'read back research_runs.status and counted findings in the database',
    };
  },
});
