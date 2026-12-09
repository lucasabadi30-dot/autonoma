import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import { unzipSync } from 'fflate';
import { loadConfig } from '@autonoma/config';
import { SAMPLE_IDENTITY } from '@autonoma/brand-kit';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import type { AssetStore } from '@autonoma/integration-storage';
import { newId } from '@autonoma/shared';
import { dispatch } from './dispatcher.js';
import type { ToolServices } from './services.js';
import { toolMap } from './tools/index.js';
import type { ToolContext, ToolOutcome } from './types.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

/** In-memory store: keeps what the tool uploads so the test can open the zip. */
function memoryStore(): AssetStore & { objects: Map<string, Uint8Array> } {
  const objects = new Map<string, Uint8Array>();
  return {
    kind: 'fs',
    objects,
    async put(bucket, path, data) {
      objects.set(`${bucket}/${path}`, data);
      return { bucket, path, bytes: data.byteLength, sha256: 'x'.repeat(64) };
    },
    async get(bucket, path) {
      const d = objects.get(`${bucket}/${path}`);
      if (!d) throw new Error('not found');
      return d;
    },
    async signedUrl(bucket, path) {
      return `https://storage.example.test/${bucket}/${path}?token=t`;
    },
  };
}

run('brand tools (real Postgres)', () => {
  let db: TestDatabase;
  const cfg = loadConfig();
  const store = memoryStore();
  const services: ToolServices = {
    scoring: cfg.scoring,
    product: cfg.product,
    verifySources: async () => [],
    trends: { name: 'none', available: false, reason: 'x' },
    adIntel: { meta_ad_library_api: { available: false, reason: 'x' } },
    mercadolibre: async () => [],
    brands: { assets: store, houseDomain: 'dumoshop.com', maxActiveBrands: 2 },
  };
  const tools = toolMap();
  const agent = 'brand-designer';
  const scopes = [...cfg.agents.agents[agent]!.ops_tools, cfg.agents.agents[agent]!.submit_tool];
  const ctx = (): ToolContext => ({
    sql: db.sql,
    caller: { agent, tokenId: '00000000-0000-7000-8000-000000000000', scopes },
    correlationId: `corr-${newId()}`,
    log: pino({ level: 'silent' }),
    now: () => new Date(),
    services,
  });
  const call = (tool: string, input: Record<string, unknown>) =>
    dispatch(tools, ctx(), tool, { idempotency_key: `k-${newId()}`, ...input });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (o: ToolOutcome): any => {
    if (!o.ok) throw new Error(`${o.tool}: ${o.error.code} ${o.error.message}`);
    return o.data;
  };
  const err = (o: ToolOutcome): string => {
    if (o.ok) throw new Error(`${o.tool} unexpectedly succeeded`);
    return o.error.message;
  };

  const products = { first: newId(), second: newId(), third: newId() };
  const rationale = 'Evaluación de las marcas activas para este producto del nicho.';
  const fit = (brand_id: string, fits: boolean, score: number) => ({
    brand_id,
    fits,
    score,
    reason: fits ? 'El nicho encaja con la promesa.' : 'La promesa no tiene nada que ver.',
  });

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.sql`insert into kill_switch (id, engaged) values (1, false)`;
    for (const [i, id] of Object.values(products).entries())
      await db.sql`
        insert into products (id, slug, name, promise, audience, status, risk_flags, source_ids)
        values (${id}, ${`p-${i}`}, ${`Producto ${i}`}, 'pendiente', '{}'::jsonb, 'planning', '{}', '{}')`;
  });
  afterAll(async () => {
    await db?.drop();
  });

  it('with no brands: asks for an identity, rejects a weak palette, then creates the brand and its kit', async () => {
    expect(data(await call('brand_get', {})).brands).toEqual([]);
    const base = {
      product_id: products.first,
      fits: [],
      projected_products: 3,
      audience_distinct: true,
      rationale_md: rationale,
    };
    expect(err(await call('brand_propose', base))).toMatch(/send `identity`/);
    const weak = { ...SAMPLE_IDENTITY, palette: { ...SAMPLE_IDENTITY.palette, text: '#cccccc' } };
    expect(err(await call('brand_propose', { ...base, identity: weak }))).toMatch(/WCAG AA/);
    const greedy = { ...SAMPLE_IDENTITY, tagline: 'Ahorro garantizado todos los meses' };
    expect(err(await call('brand_propose', { ...base, identity: greedy }))).toMatch(
      /forbidden words/,
    );

    const out = data(await call('brand_propose', { ...base, identity: SAMPLE_IDENTITY }));
    expect(out).toMatchObject({
      action: 'create',
      kit_stored: true,
      kit_files: 14,
      owner_tasks: 3,
      subdomain: 'cuentas-claras.dumoshop.com',
    });
    const [zip] = [...store.objects.entries()].filter(([k]) => k.endsWith('-kit.zip'));
    expect(zip![0]).toBe(`brands/b/${out.brand_id}/v1/cuentas-claras-kit.zip`);
    expect(Object.keys(unzipSync(zip![1]))).toContain('cuentas-claras/logo/logo-claro.svg');

    const [b] = await db.sql<{ status: string; subdomain: string; kit_asset_id: string | null }[]>`
      select status, subdomain, kit_asset_id from brands where id = ${out.brand_id}`;
    expect(b).toMatchObject({ status: 'pending_owner_assets', subdomain: 'cuentas-claras' });
    expect(b!.kit_asset_id).not.toBeNull();
    const tasks = await db.sql<{ kind: string; fields: { key: string }[] }[]>`
      select kind, fields from human_tasks where blocking_entity_id = ${out.brand_id} order by kind`;
    expect(tasks.map((t) => t.kind)).toEqual([
      'brand_facebook_page',
      'brand_instagram',
      'brand_meta_pixel',
    ]);
    expect(tasks[0]!.fields[0]!.key).toBe('meta_page_id');
    const [d] = await db.sql<{ kind: string }[]>`
      select kind from decisions where subject_id = ${out.brand_id}`;
    expect(d!.kind).toBe('brand_created');

    // Idempotent for the product; the brand designer can deliver.
    expect(data(await call('brand_propose', base)).action).toBe('already_assigned');
    data(
      await call('brand_submit_result', {
        product_id: products.first,
        brand_id: out.brand_id,
        summary_md: 'Marca nueva Cuentas Claras para finanzas del hogar.',
      }),
    );
  });

  it('demands an assessment of every active brand and reuses the one that fits', async () => {
    const [brand] = data(await call('brand_get', {})).brands;
    expect(brand.slug).toBe('cuentas-claras');
    const base = {
      product_id: products.second,
      projected_products: 1,
      audience_distinct: false,
      rationale_md: rationale,
    };
    expect(err(await call('brand_propose', { ...base, fits: [] }))).toMatch(
      /missing: cuentas-claras/,
    );
    const out = data(
      await call('brand_propose', { ...base, fits: [fit(brand.brand_id, true, 8)] }),
    );
    expect(out).toMatchObject({ action: 'reuse', brand_id: brand.brand_id });
    const [p] = await db.sql<{ brand_id: string }[]>`
      select brand_id from products where id = ${products.second}`;
    expect(p!.brand_id).toBe(brand.brand_id);
    const full = data(await call('brand_get', { brand_id: brand.brand_id }));
    expect(full.products).toBe(2);
    expect(full.owner_tasks).toHaveLength(3);
  });

  it('refuses a submit for a brand the product does not have, and a duplicate brand name', async () => {
    expect(
      err(
        await call('brand_submit_result', {
          product_id: products.third,
          brand_id: newId(),
          summary_md: 'Intento de entregar sin haber asignado marca.',
        }),
      ),
    ).toMatch(/call brand_propose first/);
    const [brand] = data(await call('brand_get', {})).brands;
    expect(
      err(
        await call('brand_propose', {
          product_id: products.third,
          fits: [fit(brand.brand_id, false, 1)],
          projected_products: 5,
          audience_distinct: true,
          rationale_md: rationale,
          identity: SAMPLE_IDENTITY,
        }),
      ),
    ).toMatch(/already exists/);
  });
});
