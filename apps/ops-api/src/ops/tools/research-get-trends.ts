import { z } from 'zod';
import { newId } from '@autonoma/shared';
import { defineTool } from '../types.js';
import { MARKETS } from './research-save-findings.js';

/**
 * Search-interest series (§10.6 TrendsProvider). While no provider is available it says so
 * plainly (so the agent falls back to web_search with sources) and raises one alert a day.
 */
export const researchGetTrends = defineTool({
  name: 'research_get_trends',
  description:
    'Interés de búsqueda (Google Trends) para palabras clave en un mercado. Si no hay proveedor disponible lo dice: ' +
    'en ese caso no inventes datos de tendencia; usá web_search y citá fuentes.',
  effect: 'read',
  input: z.strictObject({
    keywords: z.array(z.string().min(2).max(80)).min(1).max(5),
    market: z.enum(MARKETS),
    timeframe: z.enum(['3m', '12m', '5y']).default('12m'),
  }),
  handler: async (ctx, input) => {
    const p = ctx.services.trends;
    // No provider is implemented until its integration fiche is verified (§0.2): always
    // unavailable for now, with the reason, and one info alert a day.
    const reason = p.available ? 'provider not implemented yet' : (p.reason ?? 'not configured');
    await ctx.sql`
      insert into alerts (id, severity, code, message, context)
      select ${newId()}, 'info', 'trends_provider_unavailable',
             ${`Sin proveedor de tendencias: ${reason}`},
             ${ctx.sql.json({ requested_by: `agent:${ctx.caller.agent}` } as never)}
      where not exists (
        select 1 from alerts where code = 'trends_provider_unavailable'
          and created_at > now() - interval '24 hours')`;
    return {
      data: {
        available: false,
        provider: p.available ? p.name : null,
        reason,
        keywords: input.keywords,
        market: input.market,
        series: [] as { date: string; value: number }[],
      },
      verified: true,
      verification: 'provider availability read from configuration',
    };
  },
});
