import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import { z } from 'zod';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import { createApp } from './app.js';
import { issueAgentToken, revokeAgentTokens } from './ops/auth.js';
import { ALL_TOOLS } from './ops/tools/index.js';
import { defineTool, type ToolDef } from './ops/types.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const SALT = 'test-salt-test-salt-test-salt-test-salt';

// Test-only external tool to exercise the kill switch (ADR-0005 §5).
const externalProbe = defineTool({
  name: 'test_external_probe',
  description: 'test only',
  effect: 'external',
  input: z.strictObject({ value: z.string() }),
  handler: async (_ctx, input) => ({
    data: { echoed: input.value },
    verified: true,
    verification: 'test',
  }),
});

run('Ops API over MCP (real Postgres)', () => {
  let db: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let smokeToken: string;
  let ceoToken: string;

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.sql`insert into kill_switch (id, engaged) values (1, false)`;
    app = createApp({
      ops: {
        sql: db.sql,
        tokenSalt: SALT,
        log: pino({ level: 'silent' }),
        tools: [...ALL_TOOLS, externalProbe as unknown as ToolDef],
      },
    });
    smokeToken = (
      await issueAgentToken(db.sql, SALT, 'smoke', [
        'memory_search',
        'echo_submit_result',
        'test_external_probe',
      ])
    ).token;
    ceoToken = (
      await issueAgentToken(db.sql, SALT, 'ceo', [
        'memory_search',
        'decision_log',
        'alert_raise',
        'human_task_create',
      ])
    ).token;
  });

  afterAll(async () => {
    await db?.drop();
  });

  async function connect(token: string) {
    const client = new Client({ name: 'test-agent', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL('http://ops.test/mcp'), {
      fetch: (input, init) => app.fetch(new Request(input, init)),
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);
    return client;
  }

  async function call(client: Client, name: string, args: Record<string, unknown>) {
    const res = await client.callTool({ name, arguments: args });
    const text = (res.content as { type: string; text: string }[])[0]?.text ?? '{}';
    // Test helper: tool bodies are arbitrary JSON, inspected field by field below.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { isError: res.isError === true, body: JSON.parse(text) as Record<string, any> };
  }

  it('rejects missing, malformed and revoked tokens with 401 before MCP', async () => {
    const noAuth = await app.request('/mcp', { method: 'POST', body: '{}' });
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers.get('www-authenticate')).toMatch(/Bearer/);
    const bad = await app.request('/mcp', {
      method: 'POST',
      body: '{}',
      headers: { authorization: 'Bearer aut_nope' },
    });
    expect(bad.status).toBe(401);
    const { token } = await issueAgentToken(db.sql, SALT, 'temp', ['memory_search']);
    await revokeAgentTokens(db.sql, 'temp');
    const revoked = await app.request('/mcp', {
      method: 'POST',
      body: '{}',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(revoked.status).toBe(401);
  });

  it('lists only the tools in the caller scope', async () => {
    const smoke = await connect(smokeToken);
    const names = (await smoke.listTools()).tools.map((t) => t.name).sort();
    expect(names).toEqual(['echo_submit_result', 'memory_search', 'test_external_probe']);
    const submit = (await smoke.listTools()).tools.find((t) => t.name === 'echo_submit_result');
    expect(JSON.stringify(submit?.inputSchema)).toContain('idempotency_key');
    await smoke.close();
  });

  it('smoke flow: two tool calls, validated result, both audited', async () => {
    const smoke = await connect(smokeToken);
    const search = await call(smoke, 'memory_search', { query: 'precio e-book' });
    expect(search.isError).toBe(false);
    expect(search.body).toMatchObject({ ok: true, verified: true, data: { count: 0 } });
    const submit = await call(smoke, 'echo_submit_result', {
      run_ref: 'manual-1',
      message: 'hola',
      memory_hits: 0,
      idempotency_key: 'smoke-manual-1-submit',
    });
    expect(submit.body).toMatchObject({ ok: true, replayed: false, data: { accepted: true } });
    const audit =
      await db.sql`select action, status, actor from audit_log where actor = 'agent:smoke' order by created_at`;
    expect(audit.map((a) => `${a.action}:${a.status}`)).toEqual([
      'memory_search:ok',
      'echo_submit_result:ok',
    ]);
    await smoke.close();
  });

  it('is idempotent: same key replays the stored result without a second effect', async () => {
    const ceo = await connect(ceoToken);
    const args = {
      severity: 'warn',
      code: 'test_alert',
      message: 'algo pasó',
      idempotency_key: 'alert-key-0001',
    };
    const first = await call(ceo, 'alert_raise', args);
    const second = await call(ceo, 'alert_raise', args);
    expect(first.body.replayed).toBe(false);
    expect(second.body).toMatchObject({ ok: true, replayed: true, data: first.body.data });
    const [{ n }] = await db.sql<
      { n: number }[]
    >`select count(*)::int as n from alerts where code = 'test_alert'`;
    expect(n).toBe(1);
    await ceo.close();
  });

  it('requires an idempotency key for tools with effects', async () => {
    const ceo = await connect(ceoToken);
    const res = await ceo.callTool({
      name: 'alert_raise',
      arguments: { severity: 'info', code: 'x_code', message: 'hola mundo' },
    });
    expect(res.isError).toBe(true);
    await ceo.close();
  });

  it('kill switch denies external tools but internal ones keep working', async () => {
    await db.sql`update kill_switch set engaged = true, reason = 'test', engaged_at = now() where id = 1`;
    const smoke = await connect(smokeToken);
    const ext = await call(smoke, 'test_external_probe', {
      value: 'x',
      idempotency_key: 'ext-probe-0001',
    });
    expect(ext.isError).toBe(true);
    expect(ext.body).toMatchObject({ ok: false, error: { code: 'denied', reason: 'kill_switch' } });
    const ceo = await connect(ceoToken);
    const alert = await call(ceo, 'alert_raise', {
      severity: 'critical',
      code: 'ks_on',
      message: 'kill switch activo',
      idempotency_key: 'alert-ks-0001',
    });
    expect(alert.body.ok).toBe(true);
    await db.sql`update kill_switch set engaged = false where id = 1`;
    // After release the same key can be retried (previous attempt was denied, not ok).
    const retry = await call(smoke, 'test_external_probe', {
      value: 'x',
      idempotency_key: 'ext-probe-0001',
    });
    expect(retry.body).toMatchObject({ ok: true, data: { echoed: 'x' } });
    await smoke.close();
    await ceo.close();
  });

  it('decision_log and human_task_create persist and verify', async () => {
    const ceo = await connect(ceoToken);
    const d = await call(ceo, 'decision_log', {
      kind: 'set_price',
      subject_type: 'product',
      rationale_md: 'Precio inicial dentro del rango permitido por la política vigente.',
      inputs: { price_ars: 19900 },
      expected_outcome: { metric: 'conversion_rate', target: 0.02 },
      review_at: '2026-12-15T12:00:00-03:00',
      idempotency_key: 'decision-0001',
    });
    expect(d.body).toMatchObject({ ok: true, verified: true });
    const t = await call(ceo, 'human_task_create', {
      kind: 'meta_page',
      title: 'Crear Página de Facebook de la marca',
      instructions_md: 'Crear la página con el nombre de la marca y asignar el Business Manager.',
      idempotency_key: 'task-0001',
    });
    expect(t.body).toMatchObject({ ok: true, verified: true, data: { deduplicated: false } });
    const search = await call(ceo, 'memory_search', {
      query: 'rango permitido',
      scopes: ['decisions'],
    });
    expect(search.body.data.count).toBe(1);
    await ceo.close();
  });

  it('also serves 2025-era clients statelessly (raw JSON-RPC)', async () => {
    const headers = {
      authorization: `Bearer ${ceoToken}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    };
    const init = await app.request('/mcp', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'legacy', version: '1' },
        },
      }),
    });
    expect(init.status).toBe(200);
    const list = await app.request('/mcp', {
      method: 'POST',
      headers: { ...headers, 'mcp-protocol-version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    expect(list.status).toBe(200);
    const text = await list.text();
    expect(text).toContain('decision_log');
    expect(text).not.toContain('echo_submit_result');
  });
});
