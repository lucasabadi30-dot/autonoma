import { loadConfig, type ProductConfig, type Scoring } from '@autonoma/config';
import {
  mlCategoriesFor,
  verifySources,
  type MlCategoryInfo,
  type VerifyResult,
} from '@autonoma/integration-research';

/**
 * Google Trends access (§10.6): the official API is an alpha with access by request and
 * SerpApi is not contracted yet, so the default provider is disabled and says why.
 */
export interface TrendsProvider {
  name: 'google_alpha' | 'serpapi' | 'none';
  available: boolean;
  reason: string | null;
}

/** Ad intelligence (§10.6): Meta's Ad Library API does not return commercial US/AR ads. */
export interface AdIntelStatus {
  meta_ad_library_api: { available: boolean; reason: string | null };
}

/** Dependencies of the research tools, injected so tests never touch the network. */
export interface ToolServices {
  scoring: Scoring;
  product: ProductConfig;
  verifySources: (items: readonly { url: string; title: string }[]) => Promise<VerifyResult[]>;
  trends: TrendsProvider;
  adIntel: AdIntelStatus;
  mercadolibre: (query: string, limit: number) => Promise<MlCategoryInfo[]>;
}

export function defaultServices(): ToolServices {
  const cfg = loadConfig();
  return {
    scoring: cfg.scoring,
    product: cfg.product,
    verifySources: (items) => verifySources(items, { concurrency: 6, timeoutMs: 10_000 }),
    trends: {
      name: 'none',
      available: false,
      reason:
        'Google Trends API (alpha) sin acceso aprobado y SerpApi sin contratar (OWNER_TODO 17 y 26).',
    },
    mercadolibre: (query, limit) => mlCategoriesFor(query, { limit }),
    adIntel: {
      meta_ad_library_api: {
        available: false,
        reason:
          'La API de la Biblioteca de Anuncios de Meta sólo devuelve anuncios políticos/sociales o entregados en la UE; no sirve para anuncios comerciales de EE.UU./AR (§10.6).',
      },
    },
  };
}
