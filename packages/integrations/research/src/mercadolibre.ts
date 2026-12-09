import { z } from 'zod';

/**
 * Mercado Libre Argentina, public endpoints only (verified 2026-12-09 from GitHub Actions):
 * `domain_discovery/search` and `categories/{id}` answer without auth; `sites/MLA/search` and
 * `trends/MLA` answer 403 (need a registered app — OWNER_TODO 26). Gives the category a query
 * falls in and how many listings it has (a saturation proxy), never prices or sales.
 */
const API = 'https://api.mercadolibre.com';

const Discovery = z.array(
  z.looseObject({
    domain_id: z.string().optional(),
    domain_name: z.string().optional(),
    category_id: z.string(),
    category_name: z.string(),
  }),
);

const Category = z.looseObject({
  id: z.string(),
  name: z.string(),
  permalink: z.string().nullable().optional(),
  total_items_in_this_category: z.number().optional(),
  path_from_root: z.array(z.looseObject({ id: z.string(), name: z.string() })).default([]),
});

export interface MlCategoryInfo {
  category_id: string;
  category_name: string;
  domain_name: string | null;
  path: string;
  total_items: number | null;
  permalink: string | null;
  api_url: string;
}

async function getJson(doFetch: typeof fetch, url: string): Promise<unknown> {
  const res = await doFetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`mercadolibre ${res.status} for ${new URL(url).pathname}`);
  return res.json();
}

export async function mlCategoriesFor(
  query: string,
  opts: { limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<MlCategoryInfo[]> {
  const doFetch = opts.fetchImpl ?? fetch;
  const limit = Math.min(Math.max(opts.limit ?? 3, 1), 5);
  const q = encodeURIComponent(query);
  const found = Discovery.parse(
    await getJson(doFetch, `${API}/sites/MLA/domain_discovery/search?q=${q}&limit=${limit}`),
  );
  const seen = new Set<string>();
  const out: MlCategoryInfo[] = [];
  for (const d of found) {
    if (seen.has(d.category_id) || !/^MLA\d+$/.test(d.category_id)) continue;
    seen.add(d.category_id);
    const apiUrl = `${API}/categories/${d.category_id}`;
    const c = Category.parse(await getJson(doFetch, apiUrl));
    out.push({
      category_id: c.id,
      category_name: c.name,
      domain_name: d.domain_name ?? null,
      path: c.path_from_root.map((p) => p.name).join(' > ') || c.name,
      total_items: c.total_items_in_this_category ?? null,
      permalink: c.permalink ?? null,
      api_url: apiUrl,
    });
  }
  return out;
}
