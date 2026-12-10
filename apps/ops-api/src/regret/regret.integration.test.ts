import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import { createApp } from '../app.js';
import type { RegretRecord } from './regret.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

run('botón de arrepentimiento (real Postgres)', () => {
  let db: TestDatabase;
  const notified: RegretRecord[] = [];

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    await db?.drop();
  });

  const app = () =>
    createApp({
      regret: {
        sql: db.sql,
        notify: async (r) => {
          notified.push(r);
        },
      },
    });
  const post = (fields: Record<string, string>) =>
    app().request('/arrepentimiento', { method: 'POST', body: new URLSearchParams(fields) });

  it('serves the form without any login', async () => {
    const res = await app().request('/arrepentimiento');
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Enviar solicitud de arrepentimiento');
  });

  it('stores the request and shows the tracking code right away', async () => {
    const res = await post({
      email: 'cliente@example.com',
      order: '#1001',
      message: 'no lo quiero',
    });
    expect(res.status).toBe(200);
    const html = await res.text();
    const code = /ARR-[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(html)?.[0];
    expect(code).toBeTruthy();
    const [row] =
      await db.sql`select email, order_code, status from regret_requests where tracking_code = ${code!}`;
    expect(row).toMatchObject({
      email: 'cliente@example.com',
      order_code: '#1001',
      status: 'received',
    });
    expect(notified.at(-1)?.trackingCode).toBe(code);
  });

  it('rejects a bad email and ignores bots', async () => {
    expect((await post({ email: 'nope' })).status).toBe(400);
    const before = (await db.sql`select count(*)::int as n from regret_requests`)[0]!.n;
    expect((await post({ email: 'bot@example.com', website: 'x' })).status).toBe(200);
    expect((await db.sql`select count(*)::int as n from regret_requests`)[0]!.n).toBe(before);
  });
});
