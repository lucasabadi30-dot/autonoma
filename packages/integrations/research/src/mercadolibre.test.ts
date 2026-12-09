import { describe, expect, it } from 'vitest';
import { mlCategoriesFor } from './mercadolibre.js';

describe('mlCategoriesFor', () => {
  it('maps a query to categories with listing counts (public endpoints only)', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (u: string) => {
      calls.push(u);
      if (u.includes('domain_discovery'))
        return Response.json([
          {
            domain_id: 'MLA-AGENDAS',
            domain_name: 'Agendas',
            category_id: 'MLA1234',
            category_name: 'Agendas',
          },
          {
            domain_id: 'MLA-AGENDAS',
            domain_name: 'Agendas',
            category_id: 'MLA1234',
            category_name: 'Agendas',
          },
        ]);
      return Response.json({
        id: 'MLA1234',
        name: 'Agendas',
        permalink: 'https://www.mercadolibre.com.ar/c/agendas',
        total_items_in_this_category: 4321,
        path_from_root: [
          { id: 'MLA1', name: 'Librería' },
          { id: 'MLA1234', name: 'Agendas' },
        ],
      });
    }) as unknown as typeof fetch;
    const r = await mlCategoriesFor('planner digital', { fetchImpl });
    expect(r).toEqual([
      {
        category_id: 'MLA1234',
        category_name: 'Agendas',
        domain_name: 'Agendas',
        path: 'Librería > Agendas',
        total_items: 4321,
        permalink: 'https://www.mercadolibre.com.ar/c/agendas',
        api_url: 'https://api.mercadolibre.com/categories/MLA1234',
      },
    ]);
    expect(calls[0]).toBe(
      'https://api.mercadolibre.com/sites/MLA/domain_discovery/search?q=planner%20digital&limit=3',
    );
    expect(calls).toHaveLength(2);
  });

  it('surfaces HTTP errors (e.g. 403 when an endpoint needs an app)', async () => {
    const fetchImpl = (async () => Response.json({ error: 'forbidden' }, { status: 403 })) as never;
    await expect(mlCategoriesFor('x', { fetchImpl })).rejects.toThrow('mercadolibre 403');
  });
});
