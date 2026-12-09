import { z } from 'zod';
import { defineTool } from '../types.js';
import { MARKETS } from './research-save-findings.js';

interface Snapshot {
  id: string;
  title: string;
  market: string;
  data: Record<string, unknown>;
  created_at: Date;
}

/**
 * Ad intelligence (§10.6 AdIntelProvider): manual snapshots of the public Ad Library that a
 * person loaded (research runs of kind ad_scan by `human:*`), plus the status of the Meta API.
 * No automated scraping of Meta's website.
 */
export const researchAdIntel = defineTool({
  name: 'research_ad_intel',
  description:
    'Observaciones de anuncios cargadas por personas desde la Biblioteca de Anuncios de Meta (manual_snapshot) y estado de la API. ' +
    'No hace scraping. Si no hay datos, decilo en tu informe; no inventes anunciantes ni antigüedades.',
  effect: 'read',
  input: z.strictObject({
    query: z.string().min(2).max(120),
    market: z.enum(MARKETS),
    limit: z.int().min(1).max(25).default(10),
  }),
  handler: async (ctx, input) => {
    const like = `%${input.query.replace(/[%_\\]/g, (m) => `\\${m}`)}%`;
    const rows = await ctx.sql<Snapshot[]>`
      select f.id::text, f.title, f.market, f.data, f.created_at
      from research_findings f join research_runs r on r.id = f.research_run_id
      where r.kind = 'ad_scan' and r.agent like 'human:%' and f.market = ${input.market}
        and (f.title ilike ${like} or f.data::text ilike ${like})
      order by f.created_at desc
      limit ${input.limit}`;
    return {
      data: {
        providers: {
          manual_snapshot: { available: true, results: rows.length },
          meta_ad_library_api: ctx.services.adIntel.meta_ad_library_api,
        },
        results: rows.map((r) => ({
          finding_id: r.id,
          title: r.title,
          market: r.market,
          data: r.data,
          observed_at: r.created_at.toISOString(),
        })),
      },
      verified: true,
      verification: 'read from research_findings (manual ad_scan runs)',
    };
  },
});
