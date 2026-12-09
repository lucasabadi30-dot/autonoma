import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { newId } from '@autonoma/shared';
import { defineTool } from '../types.js';
import { MARKETS, RUN_KINDS } from './research-save-findings.js';

/** YYYYMMDD in Buenos Aires (the business day the run belongs to). */
function businessDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Buenos_Aires' })
    .format(now)
    .replaceAll('-', '');
}

/**
 * Opens a research run and returns its run_ref, generated here (the agent does not reliably
 * know the date). Calling again with the same idempotency_key returns the same run.
 */
export const researchStartRun = defineTool({
  name: 'research_start_run',
  description:
    'Abre una corrida de investigación para un mercado y devuelve su run_ref (usalo en todas las llamadas siguientes y en tu resultado final). Llamala una vez al empezar.',
  effect: 'internal',
  input: z.strictObject({
    market: z.enum(MARKETS),
    kind: z.enum(RUN_KINDS),
  }),
  handler: async (ctx, input) => {
    const runRef = [
      input.market.toLowerCase(),
      businessDay(ctx.now()),
      input.kind.replaceAll('_', '-'),
      randomBytes(3).toString('hex'),
    ].join('-');
    const id = newId();
    await ctx.sql`
      insert into research_runs (id, kind, market, status, run_ref, agent, started_at)
      values (${id}, ${input.kind}, ${input.market}, 'running', ${runRef}, ${ctx.caller.agent}, now())`;
    const [row] = await ctx.sql<{ id: string }[]>`
      select id from research_runs where run_ref = ${runRef}`;
    return {
      data: { run_ref: runRef, research_run_id: id, market: input.market, kind: input.kind },
      verified: row?.id === id,
      verification: 'read back research_runs row by run_ref',
    };
  },
});
