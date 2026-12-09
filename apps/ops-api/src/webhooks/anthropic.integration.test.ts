import { createHmac, randomBytes } from 'node:crypto';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { anthropicVerifier } from './wiring.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const KEY = `whsec_${randomBytes(32).toString('base64')}`;

/** Standard Webhooks signing, as Anthropic does it (webhook-id/timestamp/signature). */
function signed(body: string, key = KEY, id = `msg_${randomBytes(6).toString('hex')}`) {
  const ts = Math.floor(Date.now() / 1000).toString();
  const secret = Buffer.from(key.slice('whsec_'.length), 'base64');
  const sig = createHmac('sha256', secret).update(`${id}.${ts}.${body}`).digest('base64');
  return {
    method: 'POST',
    body,
    headers: {
      'content-type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': ts,
      'webhook-signature': `v1,${sig}`,
    },
  };
}

const event = (id: string, type: string, dataId: string) =>
  JSON.stringify({
    id,
    type: 'event',
    created_at: new Date().toISOString(),
    data: { id: dataId, type, organization_id: 'org', workspace_id: 'wrk' },
  });

run('POST /internal/anthropic/webhook', () => {
  let db: TestDatabase;
  const queued: { sessionId: string; eventId: string }[] = [];
  let failQueue = false;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = createApp({
      anthropicWebhook: {
        sql: db.sql,
        log: pino({ level: 'silent' }),
        verify: anthropicVerifier(KEY),
        enqueueFinalize: async (sessionId, eventId) => {
          if (failQueue) throw new Error('queue down');
          queued.push({ sessionId, eventId });
        },
      },
    });
  });
  afterAll(async () => {
    await db?.drop();
  });

  it('rejects unsigned and wrongly signed deliveries with 400', async () => {
    const body = event('wevt_1', 'session.status_idled', 'sesn_1');
    const unsigned = await app.request('/internal/anthropic/webhook', { method: 'POST', body });
    expect(unsigned.status).toBe(400);
    const otherKey = `whsec_${randomBytes(32).toString('base64')}`;
    const forged = await app.request('/internal/anthropic/webhook', signed(body, otherKey));
    expect(forged.status).toBe(400);
    expect(queued).toHaveLength(0);
  });

  it('queues a finalize for session end events once per event id', async () => {
    const body = event('wevt_2', 'session.status_idled', 'sesn_2');
    const first = await app.request('/internal/anthropic/webhook', signed(body));
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true, action: 'finalize_queued', duplicate: false });
    const again = await app.request('/internal/anthropic/webhook', signed(body));
    expect(await again.json()).toMatchObject({ duplicate: true });
    expect(queued).toEqual([
      { sessionId: 'sesn_2', eventId: 'wevt_2' },
      { sessionId: 'sesn_2', eventId: 'wevt_2' },
    ]);
    const rows = await db.sql`select target_id from audit_log where action = 'anthropic.webhook'`;
    expect(rows).toHaveLength(1);
  });

  it('answers 500 (so Anthropic retries) when the queue is down, and alerts on failed deployment runs', async () => {
    failQueue = true;
    const res = await app.request(
      '/internal/anthropic/webhook',
      signed(event('wevt_3', 'session.budget_reached', 'sesn_3')),
    );
    expect(res.status).toBe(500);
    failQueue = false;
    const dep = await app.request(
      '/internal/anthropic/webhook',
      signed(event('wevt_4', 'deployment_run.failed', 'drun_1')),
    );
    expect(await dep.json()).toMatchObject({ action: 'alerted' });
    const alerts = await db.sql`select code from alerts`;
    expect(alerts.map((a) => a.code)).toEqual(['deployment_run_failed']);
    const ignored = await app.request(
      '/internal/anthropic/webhook',
      signed(event('wevt_5', 'agent.updated', 'agent_1')),
    );
    expect(await ignored.json()).toMatchObject({ action: 'ignored' });
  });

  it('answers 503 when the signing key is not configured', async () => {
    const res = await createApp().request('/internal/anthropic/webhook', { method: 'POST' });
    expect(res.status).toBe(503);
  });
});
