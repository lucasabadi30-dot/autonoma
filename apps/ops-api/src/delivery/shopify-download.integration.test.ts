import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import type { OrderCheck } from '@autonoma/integration-shopify';
import type { AssetStore } from '@autonoma/integration-storage';
import { newId } from '@autonoma/shared';
import { MAX_LINKS_PER_ORDER, shopifyDownload } from './shopify-download.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

run('Shopify download page (real Postgres)', () => {
  let db: TestDatabase;
  const productId = newId();
  const orders = new Map<string, OrderCheck>();
  const store: AssetStore = {
    kind: 'fs',
    put: async () => {
      throw new Error('unused');
    },
    get: async () => new Uint8Array(),
    signedUrl: async (b, p) => `https://storage.example.test/${b}/${p}?t=1`,
  };
  const deps = () => ({
    sql: db.sql,
    store,
    shopify: { order: async (id: string) => orders.get(id) ?? null },
  });
  const client = { ip: '203.0.113.7', userAgent: 'test' };
  const order = (o: Partial<OrderCheck>): OrderCheck => ({
    name: '#1001',
    paid: true,
    cancelled: false,
    lines: [{ productId, variantTitle: 'Versión completa' }],
    ...o,
  });

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.sql`
      insert into products (id, slug, name, promise, audience, status, risk_flags, source_ids)
      values (${productId}, 'presupuesto', 'Presupuesto familiar', 'x', '{}'::jsonb, 'live', '{}', '{}')`;
    for (const [key, role, title] of [
      ['ebook', 'main', 'E-book'],
      ['planilla', 'main', 'Planilla'],
      ['bono', 'bump', 'Bono'],
    ] as const) {
      const c = newId();
      await db.sql`
        insert into product_components (id, product_id, kind, title, component_key, offer_role, sort_order, spec)
        values (${c}, ${productId}, 'ebook', ${title}, ${key}, ${role}, 0, '{}'::jsonb)`;
      await db.sql`
        insert into assets (id, owner_type, owner_id, kind, storage_bucket, storage_path, bytes, sha256)
        values (${newId()}, 'product_component', ${c}, 'pdf', 'products', ${`p/${productId}/v1/${key}.pdf`}, 10, 'x')`;
    }
  });
  afterAll(async () => {
    await db?.drop();
  });

  it('rejects malformed links, unknown or mismatched orders', async () => {
    expect((await shopifyDownload(deps(), 'abc', '1001', client)).status).toBe(400);
    expect((await shopifyDownload(deps(), '555', undefined, client)).status).toBe(400);
    expect((await shopifyDownload(deps(), '555', '1001', client)).status).toBe(404);
    orders.set('555', order({}));
    expect((await shopifyDownload(deps(), '555', '9999', client)).status).toBe(404);
  });

  it('waits for payment and refuses cancelled orders', async () => {
    orders.set('556', order({ paid: false }));
    expect((await shopifyDownload(deps(), '556', '1001', client)).status).toBe(402);
    orders.set('557', order({ cancelled: true }));
    expect((await shopifyDownload(deps(), '557', '1001', client)).status).toBe(410);
  });

  it('gives the main files, the bonus only with the bonus version, and caps the links', async () => {
    orders.set('558', order({}));
    const plain = await shopifyDownload(deps(), '558', '1001', client);
    expect(plain.status).toBe(200);
    expect(plain.html).toContain('ebook.pdf');
    expect(plain.html).toContain('planilla.pdf');
    expect(plain.html).not.toContain('bono.pdf');
    orders.set('559', order({ lines: [{ productId, variantTitle: 'Versión completa con bono' }] }));
    const bonus = await shopifyDownload(deps(), '559', '1001', client);
    expect(bonus.html).toContain('bono.pdf');
    const [n] = await db.sql<{ n: number }[]>`
      select count(*)::int as n from download_events where external_order = 'shopify:559'`;
    expect(n!.n).toBe(3);
    for (let i = 0; i < MAX_LINKS_PER_ORDER / 3; i++)
      await shopifyDownload(deps(), '559', '1001', client);
    expect((await shopifyDownload(deps(), '559', '1001', client)).status).toBe(429);
  });

  it('ignores lines that are not ours', async () => {
    orders.set('560', order({ lines: [{ productId: null, variantTitle: null }] }));
    expect((await shopifyDownload(deps(), '560', '1001', client)).status).toBe(404);
  });
});
