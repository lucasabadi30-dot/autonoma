import { z } from 'zod';
import type { MlCategoryInfo } from '@autonoma/integration-research';
import { defineTool } from '../types.js';

interface MarketplaceData {
  available: boolean;
  query: string;
  categories: MlCategoryInfo[];
  reason: string | null;
}

/**
 * Mercado Libre Argentina (§10.6), public endpoints only: the categories a query falls in and
 * how many listings each has (a local supply / saturation proxy). Search results, prices and
 * trends need a registered app (403 without it, verified 2026-12-09).
 */
export const researchMarketplaceAr = defineTool({
  name: 'research_marketplace_ar',
  description:
    'Mercado Libre Argentina: en qué categorías cae una búsqueda y cuántas publicaciones tiene cada una (proxy de oferta/saturación local). ' +
    'No da precios ni ventas. Para citarlo como fuente usá el permalink de la categoría.',
  effect: 'read',
  input: z.strictObject({
    query: z.string().min(2).max(120),
    limit: z.int().min(1).max(5).default(3),
  }),
  handler: async (
    ctx,
    input,
  ): Promise<{ data: MarketplaceData; verified: boolean; verification: string }> => {
    try {
      const categories = await ctx.services.mercadolibre(input.query, input.limit);
      return {
        data: { available: true, query: input.query, categories, reason: null },
        verified: true,
        verification: 'read from api.mercadolibre.com (domain_discovery + categories)',
      };
    } catch (e) {
      ctx.log.warn({ err: e instanceof Error ? e.message : String(e) }, 'mercadolibre failed');
      return {
        data: {
          available: false,
          query: input.query,
          categories: [],
          reason: 'Mercado Libre no respondió; seguí con web_search y citá fuentes.',
        },
        verified: true,
        verification: 'api.mercadolibre.com call failed; nothing returned',
      };
    }
  },
});
