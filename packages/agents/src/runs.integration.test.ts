import { loadConfig } from '@autonoma/config';
import { verifyAgentToken } from '@autonoma/db';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import type { RunReport, SubmitCall } from '@autonoma/integration-anthropic';
import { createLogger, newId } from '@autonoma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  finalizeSession,
  reconcileManagedRuns,
  runSdkAgent,
  startManagedRun,
  type ManagedPort,
  type RunsDeps,
} from './runs.js';
import { loadAgentSources } from './sources.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const SALT = 'test-salt-test-salt-test-salt-test-salt';

function report(sessionId: string, over: Partial<RunReport> = {}): RunReport {
  return {
    runtime: 'managed',
    sessionId,
    status: 'succeeded',
    usage: {
      inputTokens: 1200n,
      outputTokens: 300n,
      cacheReadTokens: 50n,
      webSearches: 0,
      costUsdMicros: 30_000n,
      runtimeMs: 4200n,
    },
    submit: null,
    error: null,
    session: {
      agentName: 'autonoma-staging-smoke',
      deploymentId: null,
      metadata: {},
      createdAt: null,
    },
    ...over,
  };
}

/** In-memory Managed Agents: sessions answer collect() with whatever the test sets. */
class FakeManaged implements ManagedPort {
  reports = new Map<string, RunReport>();
  nudges: string[] = [];
  started: { metadata: Record<string, string>; budgetUsd: number }[] = [];
  async start(opts: Parameters<ManagedPort['start']>[0]) {
    const sessionId = `sesn_${newId()}`;
    this.started.push({ metadata: opts.metadata, budgetUsd: opts.budgetUsd });
    this.reports.set(
      sessionId,
      report(sessionId, {
        status: 'running',
        session: {
          agentName: 'autonoma-staging-smoke',
          deploymentId: null,
          metadata: opts.metadata,
        },
      }),
    );
    return { sessionId };
  }
  async collect(sessionId: string) {
    const r = this.reports.get(sessionId);
    if (!r) throw new Error(`unknown session ${sessionId}`);
    return r;
  }
  async nudgeSubmit(sessionId: string) {
    this.nudges.push(sessionId);
  }
}

run('agent run lifecycle (real Postgres)', () => {
  let db: TestDatabase;
  let deps: RunsDeps;
  const managed = new FakeManaged();
  const resolver = {
    resolve: async () => ({ agentId: 'agent_1', environmentId: 'env_1', vaultId: 'vlt_1' }),
  };

  beforeAll(async () => {
    db = await createTestDatabase();
    deps = {
      sql: db.sql,
      env: 'staging',
      config: loadConfig(),
      log: createLogger('test', 'silent'),
    };
  });
  afterAll(async () => {
    await db?.drop();
  });

  /** What the Ops API dispatcher leaves behind for an accepted submit. */
  async function auditedSubmit(agent: string, tool: string, key: string, input: object) {
    await db.sql`insert into audit_log (id, actor, action, input, status, idempotency_key, correlation_id)
                 values (${newId()}, ${`agent:${agent}`}, ${tool}, ${db.sql.json(input as never)}, 'ok', ${key}, 'c')`;
  }
  const submit = (tool: string, key: string | null, input: object = {}): SubmitCall => ({
    tool,
    idempotencyKey: key,
    input: input as Record<string, unknown>,
    outcome: { ok: true },
    isError: false,
  });
  const runRow = async (sessionId: string) =>
    (await db.sql`select * from agent_runs where session_id = ${sessionId}`)[0];

  it('starts a session with budget and agent_run_id metadata, then records a validated result', async () => {
    const { agentRunId, sessionId } = await startManagedRun(
      { ...deps, managed, resolver },
      { agent: 'smoke', trigger: 'manual', message: 'hola' },
    );
    expect(managed.started.at(-1)).toMatchObject({
      budgetUsd: 0.5,
      metadata: { agent_run_id: agentRunId, autonoma_agent: 'smoke', autonoma_trigger: 'manual' },
    });
    expect(await runRow(sessionId)).toMatchObject({ id: agentRunId, status: 'running' });

    expect(await finalizeSession({ ...deps, managed }, sessionId)).toEqual({
      outcome: 'running',
      agentRunId,
    });

    const payload = { run_ref: 'r1', message: 'encontré 0', memory_hits: 0 };
    await auditedSubmit('smoke', 'echo_submit_result', 'smoke-r1', payload);
    managed.reports.set(
      sessionId,
      report(sessionId, {
        submit: submit('echo_submit_result', 'smoke-r1', payload),
        session: {
          agentName: 'autonoma-staging-smoke',
          deploymentId: null,
          metadata: { agent_run_id: agentRunId },
          createdAt: null,
        },
      }),
    );
    expect(await finalizeSession({ ...deps, managed }, sessionId)).toMatchObject({
      outcome: 'finalized',
      status: 'succeeded',
      outputValid: true,
    });
    const row = await runRow(sessionId);
    expect(row).toMatchObject({
      status: 'succeeded',
      output_valid: true,
      output: payload,
      input_tokens: 1200n,
      output_tokens: 300n,
      cache_read_tokens: 50n,
      cost_usd_micros: 30_000n,
      runtime_ms: 4200n,
    });
    expect(row?.finished_at).toBeInstanceOf(Date);
    // Webhook and reconcile may both arrive: the second pass changes nothing.
    expect(await finalizeSession({ ...deps, managed }, sessionId)).toEqual({
      outcome: 'already_final',
      agentRunId,
    });
  });

  it('nudges once when the session ends without a valid submit, then fails and alerts', async () => {
    const sessionId = `sesn_${newId()}`;
    managed.reports.set(sessionId, report(sessionId));
    expect((await finalizeSession({ ...deps, managed }, sessionId)).outcome).toBe('nudged');
    expect(managed.nudges).toContain(sessionId);
    expect((await runRow(sessionId))?.nudged_at).toBeInstanceOf(Date);

    const out = await finalizeSession({ ...deps, managed }, sessionId);
    expect(out).toMatchObject({ outcome: 'finalized', status: 'failed', outputValid: false });
    expect((await runRow(sessionId))?.error).toMatch(/no valid echo_submit_result/);
    const alerts =
      await db.sql`select code from alerts where context->>'session_id' = ${sessionId}`;
    expect(alerts.map((a) => a.code)).toEqual(['agent_run_failed']);
  });

  it('never trusts a submit the Ops API did not record as ok for this same agent', async () => {
    const sessionId = `sesn_${newId()}`;
    // Recorded ok, but by another agent; and a second call that was never recorded.
    await auditedSubmit('ceo', 'echo_submit_result', 'smoke-forged', { run_ref: 'x' });
    managed.reports.set(
      sessionId,
      report(sessionId, { submit: submit('echo_submit_result', 'smoke-forged') }),
    );
    await db.sql`insert into agent_runs (id, agent, runtime, session_id, trigger, input, status, nudged_at)
                 values (${newId()}, 'smoke', 'managed', ${sessionId}, 'manual', '{}', 'running', now())`;
    const out = await finalizeSession({ ...deps, managed }, sessionId);
    expect(out).toMatchObject({ status: 'failed', outputValid: false });
    expect((await runRow(sessionId))?.error).toMatch(/not recorded as ok/);
  });

  it('rejects a submit replayed from an earlier run (same idempotency key)', async () => {
    const payload = { run_ref: 'manual', message: 'viejo', memory_hits: 0 };
    await db.sql`insert into audit_log (id, actor, action, input, status, idempotency_key, correlation_id, created_at)
                 values (${newId()}, 'agent:smoke', 'echo_submit_result', ${db.sql.json(payload as never)},
                         'ok', 'smoke-replayed', 'c', now() - interval '1 day')`;
    const sessionId = `sesn_${newId()}`;
    managed.reports.set(
      sessionId,
      report(sessionId, { submit: submit('echo_submit_result', 'smoke-replayed', payload) }),
    );
    await db.sql`insert into agent_runs (id, agent, runtime, session_id, trigger, input, status, nudged_at, started_at)
                 values (${newId()}, 'smoke', 'managed', ${sessionId}, 'manual', '{}', 'running', now(), now())`;
    const out = await finalizeSession({ ...deps, managed }, sessionId);
    expect(out).toMatchObject({ status: 'failed', outputValid: false });
    expect((await runRow(sessionId))?.error).toMatch(/during this run/);
  });

  it('adopts sessions started by a scheduled deployment and records budget_reached', async () => {
    const sessionId = `sesn_${newId()}`;
    managed.reports.set(
      sessionId,
      report(sessionId, {
        status: 'budget_reached',
        session: {
          agentName: 'autonoma-staging-smoke',
          deploymentId: 'depl_1',
          metadata: {},
          createdAt: '2026-12-09T08:25:03Z',
        },
      }),
    );
    expect(await finalizeSession({ ...deps, managed }, sessionId)).toMatchObject({
      outcome: 'finalized',
      status: 'budget_reached',
    });
    expect(await runRow(sessionId)).toMatchObject({
      agent: 'smoke',
      trigger: 'deployment',
      deployment_id: 'depl_1',
      status: 'budget_reached',
      output_valid: false,
      started_at: new Date('2026-12-09T08:25:03Z'),
    });
    const alerts =
      await db.sql`select code from alerts where context->>'session_id' = ${sessionId}`;
    expect(alerts.map((a) => a.code)).toEqual(['agent_budget_reached']);
  });

  it('ignores sessions of other systems or environments', async () => {
    for (const name of ['autonoma-production-smoke', 'someone-else', null]) {
      const sessionId = `sesn_${newId()}`;
      managed.reports.set(
        sessionId,
        report(sessionId, {
          session: { agentName: name, deploymentId: null, metadata: {}, createdAt: null },
        }),
      );
      expect((await finalizeSession({ ...deps, managed }, sessionId)).outcome).toBe('ignored');
      expect(await runRow(sessionId)).toBeUndefined();
    }
  });

  it('reconciles: fails runs whose session never started and adopts missed deployment runs', async () => {
    const stale = newId();
    await db.sql`insert into agent_runs (id, agent, runtime, trigger, input, status, started_at)
                 values (${stale}, 'smoke', 'managed', 'manual', '{}', 'running', now() - interval '1 hour')`;
    const missed = `sesn_${newId()}`;
    const payload = { run_ref: 'dep', message: 'ok', memory_hits: 2 };
    await auditedSubmit('smoke', 'echo_submit_result', 'smoke-dep', payload);
    managed.reports.set(
      missed,
      report(missed, {
        submit: submit('echo_submit_result', 'smoke-dep', payload),
        session: {
          agentName: 'autonoma-staging-smoke',
          deploymentId: 'depl_2',
          metadata: {},
          createdAt: null,
        },
      }),
    );
    async function* recent() {
      yield { id: missed, agentName: 'autonoma-staging-smoke' };
      yield { id: 'sesn_foreign', agentName: 'other-agent' };
    }
    const stats = await reconcileManagedRuns({ ...deps, managed, recentSessions: recent });
    expect(stats).toMatchObject({ failedToStart: 1, finalized: 1, errors: 0 });
    expect((await db.sql`select status, error from agent_runs where id = ${stale}`)[0]).toEqual({
      status: 'failed',
      error: 'session never started',
    });
    expect(await runRow(missed)).toMatchObject({ status: 'succeeded', output_valid: true });
  });

  it('runs on the Agent SDK with an ephemeral token that works during the run only', async () => {
    let tokenDuringRun = '';
    const result = await runSdkAgent(
      {
        ...deps,
        sources: loadAgentSources(),
        opsApiUrl: 'http://localhost:8787',
        tokenSalt: SALT,
        runSdk: async (opts) => {
          tokenDuringRun = opts.opsToken;
          expect(opts.opsMcpUrl).toBe('http://localhost:8787/mcp');
          expect(opts.tools).toEqual(['memory_search', 'echo_submit_result']);
          expect(opts.systemPrompt).toContain('echo_submit_result');
          const caller = await verifyAgentToken(db.sql, SALT, opts.opsToken);
          expect(caller).toMatchObject({ agent: 'smoke', scopes: opts.tools });
          const payload = { run_ref: 'sdk', message: 'ok', memory_hits: 1 };
          await auditedSubmit('smoke', 'echo_submit_result', 'smoke-sdk', payload);
          return {
            ...report('sdk-session-1', { runtime: 'sdk', session: undefined }),
            submit: submit('echo_submit_result', 'smoke-sdk', payload),
          };
        },
      },
      { agent: 'smoke', trigger: 'manual', message: 'hola' },
    );
    expect(result).toMatchObject({ status: 'succeeded', outputValid: true });
    expect(await verifyAgentToken(db.sql, SALT, tokenDuringRun)).toBeNull();
    expect(await runRow('sdk-session-1')).toMatchObject({
      runtime: 'sdk',
      status: 'succeeded',
      cost_usd_micros: 30_000n,
    });
  });
});
