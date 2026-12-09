import { describe, expect, it, vi } from 'vitest';
import { ManagedAgentRunner } from './managed.js';
import { listCostCentsToMicros, usdFloatToMicros, usdToBudgetCents } from './money.js';
import { runWithAgentSdk } from './sdk.js';
import { extractSubmit } from './submit.js';

const okOutcome = JSON.stringify({
  ok: true,
  tool: 'echo_submit_result',
  verified: true,
  data: { accepted: true },
});

describe('money conversions', () => {
  it('budget USD → cents string, list_cost cents → micros, SDK float → micros', () => {
    expect(usdToBudgetCents(3)).toBe('300');
    expect(usdToBudgetCents(1.255)).toBe('126');
    expect(() => usdToBudgetCents(0)).toThrow();
    expect(listCostCentsToMicros('187')).toBe(1_870_000n);
    expect(listCostCentsToMicros(null)).toBe(0n);
    expect(() => listCostCentsToMicros('1.5')).toThrow();
    expect(usdFloatToMicros(0.123456)).toBe(123_456n);
  });
});

describe('extractSubmit', () => {
  it('takes the last submit call on the ops server and parses its outcome', () => {
    const events = [
      {
        type: 'agent.mcp_tool_use',
        id: 'u1',
        name: 'memory_search',
        input: { query: 'x' },
        mcp_server_name: 'ops',
      },
      {
        type: 'agent.mcp_tool_use',
        id: 'u2',
        name: 'echo_submit_result',
        input: { idempotency_key: 'k1' },
        mcp_server_name: 'ops',
      },
      {
        type: 'agent.mcp_tool_result',
        mcp_tool_use_id: 'u2',
        content: [{ type: 'text', text: '{"ok":false}' }],
        is_error: true,
      },
      {
        type: 'agent.mcp_tool_use',
        id: 'u3',
        name: 'echo_submit_result',
        input: { idempotency_key: 'k2' },
        mcp_server_name: 'ops',
      },
      {
        type: 'agent.mcp_tool_result',
        mcp_tool_use_id: 'u3',
        content: [{ type: 'text', text: okOutcome }],
      },
      {
        type: 'agent.mcp_tool_use',
        id: 'u4',
        name: 'evil_submit_result',
        input: {},
        mcp_server_name: 'other',
      },
    ];
    expect(extractSubmit(events)).toMatchObject({
      tool: 'echo_submit_result',
      idempotencyKey: 'k2',
      isError: false,
      outcome: { ok: true },
    });
  });

  it('returns null without a submit call and tolerates non-JSON results', () => {
    expect(extractSubmit([{ type: 'agent.message' }])).toBeNull();
    const s = extractSubmit([
      {
        type: 'agent.mcp_tool_use',
        id: 'u',
        name: 'x_submit_result',
        input: {},
        mcp_server_name: 'ops',
      },
      {
        type: 'agent.mcp_tool_result',
        mcp_tool_use_id: 'u',
        content: [{ type: 'text', text: 'not json' }],
      },
    ]);
    expect(s).toMatchObject({ outcome: null, idempotencyKey: null });
  });
});

describe('ManagedAgentRunner', () => {
  function fakeClient(session: Record<string, unknown>, events: unknown[]) {
    const create = vi.fn().mockResolvedValue({ id: 'sesn_1' });
    const send = vi.fn().mockResolvedValue({});
    const client = {
      beta: {
        sessions: {
          create,
          retrieve: vi.fn().mockResolvedValue(session),
          events: {
            send,
            list: () => ({
              async *[Symbol.asyncIterator]() {
                yield* events;
              },
            }),
          },
        },
      },
    };
    return { client: client as never, create, send };
  }

  it('creates a budgeted session with the message and run metadata', async () => {
    const { client, create } = fakeClient({}, []);
    const runner = new ManagedAgentRunner(client);
    await runner.start({
      agentId: 'agent_1',
      environmentId: 'env_1',
      vaultIds: ['vlt_1'],
      budgetUsd: 3,
      message: 'hola',
      metadata: { agent_run_id: 'r1' },
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        agent: 'agent_1',
        vault_ids: ['vlt_1'],
        budget: { type: 'limit', max_list_cost: { amount: '300', currency: 'USD' } },
        metadata: { agent_run_id: 'r1' },
        initial_events: [{ type: 'user.message', content: [{ type: 'text', text: 'hola' }] }],
      }),
    );
  });

  it('collects usage, cost and the submit result from a finished session', async () => {
    const session = {
      status: 'idle',
      usage: {
        input_tokens: 5000,
        output_tokens: 3200,
        cache_read_input_tokens: 20000,
        list_cost: { amount: '187', currency: 'USD' },
        active_seconds: 342.5,
        server_tool_use: { web_search_requests: 3 },
      },
    };
    const events = [
      {
        type: 'agent.mcp_tool_use',
        id: 'u',
        name: 'echo_submit_result',
        input: { idempotency_key: 'k' },
        mcp_server_name: 'ops',
      },
      {
        type: 'agent.mcp_tool_result',
        mcp_tool_use_id: 'u',
        content: [{ type: 'text', text: okOutcome }],
      },
      { type: 'session.status_idle', stop_reason: { type: 'end_turn' } },
    ];
    const report = await new ManagedAgentRunner(fakeClient(session, events).client).collect(
      'sesn_1',
    );
    expect(report).toMatchObject({
      status: 'succeeded',
      error: null,
      submit: { idempotencyKey: 'k' },
    });
    expect(report.usage).toEqual({
      inputTokens: 5000n,
      outputTokens: 3200n,
      cacheReadTokens: 20000n,
      webSearches: 3,
      costUsdMicros: 1_870_000n,
      runtimeMs: 342_500n,
    });
  });

  it('maps budget_reached and terminated sessions', async () => {
    const budget = await new ManagedAgentRunner(
      fakeClient({ status: 'idle', usage: {} }, [
        { type: 'session.status_idle', stop_reason: { type: 'budget_reached' } },
      ]).client,
    ).collect('s');
    expect(budget.status).toBe('budget_reached');
    const dead = await new ManagedAgentRunner(
      fakeClient({ status: 'terminated', usage: {} }, []).client,
    ).collect('s');
    expect(dead).toMatchObject({ status: 'failed', error: 'session terminated' });
  });
});

const healthyFetch = (async () => new Response('{"ok":true}')) as typeof fetch;

describe('runWithAgentSdk', () => {
  it('disables built-in tools, pre-approves only scoped ops tools and reports cost', async () => {
    let seen: Record<string, unknown> = {};
    const queryImpl = ((args: { prompt: string; options: Record<string, unknown> }) => {
      seen = args.options;
      return (async function* () {
        yield {
          type: 'assistant',
          message: {
            content: [
              {
                type: 'tool_use',
                id: 't1',
                name: 'mcp__ops__echo_submit_result',
                input: { idempotency_key: 'kk' },
              },
            ],
          },
        };
        yield {
          type: 'user',
          message: {
            content: [
              {
                type: 'tool_result',
                tool_use_id: 't1',
                content: [{ type: 'text', text: okOutcome }],
              },
            ],
          },
        };
        yield {
          type: 'result',
          subtype: 'success',
          is_error: false,
          session_id: 'sdk-1',
          total_cost_usd: 0.42,
          duration_ms: 1234,
          modelUsage: {
            'claude-haiku-5-5': {
              inputTokens: 10,
              outputTokens: 5,
              cacheReadInputTokens: 2,
              cacheCreationInputTokens: 0,
            },
          },
        };
      })();
    }) as never;
    const report = await runWithAgentSdk({
      model: 'claude-haiku-5-5',
      systemPrompt: 's',
      message: 'm',
      budgetUsd: 1,
      opsMcpUrl: 'https://ops.test/mcp',
      opsToken: 'aut_x',
      tools: ['memory_search', 'echo_submit_result'],
      queryImpl,
      fetchImpl: healthyFetch,
    });
    expect(seen).toMatchObject({
      tools: [],
      permissionMode: 'dontAsk',
      maxBudgetUsd: 1,
      allowedTools: ['mcp__ops__memory_search', 'mcp__ops__echo_submit_result'],
      mcpServers: {
        ops: {
          type: 'http',
          url: 'https://ops.test/mcp',
          headers: { Authorization: 'Bearer aut_x' },
          alwaysLoad: true,
        },
      },
    });
    expect(report).toMatchObject({
      runtime: 'sdk',
      sessionId: 'sdk-1',
      status: 'succeeded',
      submit: { tool: 'echo_submit_result', idempotencyKey: 'kk' },
    });
    expect(report.usage).toMatchObject({
      inputTokens: 10n,
      costUsdMicros: 420_000n,
      runtimeMs: 1234n,
    });
  });

  it('reports budget exhaustion distinctly', async () => {
    const queryImpl = (() =>
      (async function* () {
        yield {
          type: 'result',
          subtype: 'error_max_budget_usd',
          is_error: true,
          session_id: 's',
          total_cost_usd: 1.01,
          duration_ms: 1,
          modelUsage: {},
        };
      })()) as never;
    const r = await runWithAgentSdk({
      model: 'm',
      systemPrompt: 's',
      message: 'm',
      budgetUsd: 1,
      opsMcpUrl: 'https://ops.test/mcp',
      opsToken: 't',
      tools: [],
      queryImpl,
      fetchImpl: healthyFetch,
    });
    expect(r.status).toBe('budget_reached');
  });

  it('fails with a clear error when the ops MCP server did not connect', async () => {
    const queryImpl = (() =>
      (async function* () {
        yield { type: 'system', subtype: 'init', mcp_servers: [{ name: 'ops', status: 'failed' }] };
        yield {
          type: 'result',
          subtype: 'success',
          is_error: false,
          session_id: 's',
          total_cost_usd: 0.01,
          duration_ms: 1,
          modelUsage: {},
        };
      })()) as never;
    const r = await runWithAgentSdk({
      model: 'm',
      systemPrompt: 's',
      message: 'm',
      budgetUsd: 1,
      opsMcpUrl: 'https://ops.test/mcp',
      opsToken: 't',
      tools: [],
      queryImpl,
      fetchImpl: healthyFetch,
    });
    expect(r).toMatchObject({ status: 'failed', error: 'ops mcp server failed at start' });
  });

  it('does not start the agent when the Ops API never becomes healthy', async () => {
    let started = false;
    const queryImpl = (() => {
      started = true;
      return (async function* () {})();
    }) as never;
    const urls: string[] = [];
    const r = await runWithAgentSdk({
      model: 'm',
      systemPrompt: 's',
      message: 'm',
      budgetUsd: 1,
      opsMcpUrl: 'https://ops.test/mcp',
      opsToken: 't',
      tools: [],
      queryImpl,
      fetchImpl: (async (u: string) => {
        urls.push(u);
        return new Response('', { status: 502 });
      }) as never,
      warmupMs: 0,
    });
    expect(started).toBe(false);
    expect(urls[0]).toBe('https://ops.test/health');
    expect(r).toMatchObject({ status: 'failed', error: 'ops api not healthy (http 502)' });
  });
});
