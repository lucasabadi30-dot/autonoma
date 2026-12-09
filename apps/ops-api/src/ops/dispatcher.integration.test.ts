import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import { dispatch } from './dispatcher.js';
import { defaultServices } from './services.js';
import { toolMap } from './tools/index.js';
import type { ToolContext } from './types.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

run('dispatcher authorization', () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    await db?.drop();
  });

  const ctx = (scopes: string[]): ToolContext => ({
    sql: db.sql,
    caller: { agent: 'smoke', tokenId: '00000000-0000-7000-8000-000000000000', scopes },
    correlationId: 'corr-1',
    log: pino({ level: 'silent' }),
    now: () => new Date(),
    services: defaultServices(),
  });

  it('returns 403 forbidden for a tool outside the agent scope and audits it', async () => {
    const out = await dispatch(toolMap(), ctx(['memory_search']), 'decision_log', {});
    expect(out).toMatchObject({ ok: false, error: { code: 'forbidden', status: 403 } });
    const [row] =
      await db.sql`select actor, action, status from audit_log where correlation_id = 'corr-1'`;
    expect(row).toMatchObject({
      actor: 'agent:smoke',
      action: 'decision_log',
      status: 'forbidden',
    });
  });

  it('returns 404 for unknown tools and 400 with field paths for invalid input', async () => {
    expect(await dispatch(toolMap(), ctx([]), 'nope', {})).toMatchObject({
      ok: false,
      error: { status: 404 },
    });
    const bad = await dispatch(toolMap(), ctx(['memory_search']), 'memory_search', { query: 'x' });
    expect(bad).toMatchObject({ ok: false, error: { code: 'invalid_input', status: 400 } });
    expect(bad.ok === false && bad.error.message).toContain('query');
  });

  it('fails closed when the kill switch row is missing', async () => {
    await db.sql`delete from kill_switch`;
    const { defineTool } = await import('./types.js');
    const { z } = await import('zod');
    const ext = defineTool({
      name: 'ext',
      description: 't',
      effect: 'external',
      input: z.strictObject({}),
      handler: async () => ({ data: {}, verified: true, verification: 't' }),
    });
    const out = await dispatch(new Map([['ext', ext as never]]), ctx(['ext']), 'ext', {
      idempotency_key: 'k-00000001',
    });
    expect(out).toMatchObject({ ok: false, error: { code: 'denied', reason: 'kill_switch' } });
  });
});
