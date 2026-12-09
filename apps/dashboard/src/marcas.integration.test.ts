import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import { newId } from '@autonoma/shared';
import { GET, POST } from '../app/marcas/route';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

run('/marcas (real Postgres)', () => {
  let db: TestDatabase;
  const brandId = newId();
  const pageTask = newId();
  const pixelTask = newId();
  const PW = 'a-long-generated-password';
  const auth = `Basic ${Buffer.from(`dueño:${PW}`).toString('base64')}`;
  const post = (body: Record<string, string>, origin = 'https://panel.example.test') =>
    POST(
      new Request('https://panel.example.test/marcas', {
        method: 'POST',
        headers: { authorization: auth, origin },
        body: new URLSearchParams(body),
      }),
    );
  const field = (key: string) => ({
    key,
    label: key,
    pattern: '^[0-9]{5,25}$',
    hint: 'números',
    required: true,
  });

  beforeAll(async () => {
    db = await createTestDatabase();
    process.env.DATABASE_URL = db.url;
    process.env.DASHBOARD_PASSWORD = PW;
    process.env.HOUSE_DOMAIN = 'dumora.store';
    await db.sql`
      insert into brands (id, slug, name, status, subdomain, identity, legal_entity)
      values (${brandId}, 'cuentas-claras', 'Cuentas Claras', 'pending_owner_assets', 'cuentas-claras',
              ${db.sql.json({ tagline: 'Ordená la plata' })}, '{}'::jsonb)`;
    await db.sql`
      insert into human_tasks (id, kind, title, instructions_md, blocking_entity_type, blocking_entity_id, fields) values
        (${pageTask}, 'brand_facebook_page', 'Crear la Página', 'pasos', 'brand', ${brandId}, ${db.sql.json([field('meta_page_id')])}),
        (${pixelTask}, 'brand_meta_pixel', 'Crear el píxel', 'pasos', 'brand', ${brandId}, ${db.sql.json([field('meta_pixel_id')])})`;
  });
  afterAll(async () => {
    await db?.drop();
  });

  it('shows the brand and its open tasks behind basic auth', async () => {
    expect((await GET(new Request('https://panel.example.test/marcas'))).status).toBe(401);
    const res = await GET(
      new Request('https://panel.example.test/marcas', { headers: { authorization: auth } }),
    );
    const body = await res.text();
    expect(res.status).toBe(200);
    expect(body).toContain('cuentas-claras.dumora.store');
    expect(body).toContain('name="meta_page_id"');
  });

  it('rejects cross-site and malformed posts, then stores the IDs and activates the brand', async () => {
    expect(
      (await post({ task_id: pageTask, meta_page_id: '123456789' }, 'https://evil.example')).status,
    ).toBe(403);
    expect((await post({ task_id: pageTask, meta_page_id: 'abc' })).status).toBe(400);
    expect((await post({ task_id: pageTask, meta_page_id: '123456789' })).status).toBe(200);
    let [b] = await db.sql<{ status: string; meta_page_id: string | null }[]>`
      select status, meta_page_id from brands where id = ${brandId}`;
    expect(b).toEqual({ status: 'pending_owner_assets', meta_page_id: '123456789' });
    expect((await post({ task_id: pixelTask, meta_pixel_id: '987654321' })).status).toBe(200);
    [b] = await db.sql`select status, meta_page_id from brands where id = ${brandId}`;
    expect(b!.status).toBe('active');
    const tasks = await db.sql<{ status: string; values: unknown }[]>`
      select status, values from human_tasks where blocking_entity_id = ${brandId} order by kind`;
    expect(tasks.map((t) => t.status)).toEqual(['done', 'done']);
    const [a] = await db.sql<{ n: number }[]>`
      select count(*)::int as n from audit_log where action = 'human_task_done'`;
    expect(a!.n).toBe(2);
    // A second submit of a done task changes nothing.
    expect((await post({ task_id: pageTask, meta_page_id: '111111111' })).status).toBe(200);
    [b] = await db.sql`select status, meta_page_id from brands where id = ${brandId}`;
    expect(b!.meta_page_id).toBe('123456789');
  });
});
