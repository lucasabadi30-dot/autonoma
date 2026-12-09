import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { usdFloatToMicros } from './money.js';
import { OPS_MCP_SERVER_NAME } from './submit.js';
import type { RunReport, SubmitCall } from './types.js';

export interface SdkRunOptions {
  model: string;
  effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  systemPrompt: string;
  message: string;
  budgetUsd: number;
  opsMcpUrl: string;
  /** Agent's Ops API token. Passed only in the MCP header; never logged. */
  opsToken: string;
  /** Ops API tool names the agent may call (its scopes). */
  tools: readonly string[];
  maxTurns?: number;
  /** Injected for tests. */
  queryImpl?: typeof query;
  /** Injected for tests (Ops API warm-up). */
  fetchImpl?: typeof fetch;
  /** Max wait for the Ops API /health before starting (ms). Default 90 s. */
  warmupMs?: number;
}

/**
 * The Ops API may be asleep (Railway) when a run starts: wake it before the SDK connects,
 * since the MCP connect timeout is short and a run without its tools is wasted spend.
 */
async function warmUpOpsApi(opts: SdkRunOptions): Promise<string | null> {
  const doFetch = opts.fetchImpl ?? fetch;
  const health = new URL('/health', opts.opsMcpUrl).toString();
  const deadline = Date.now() + (opts.warmupMs ?? 90_000);
  let last: string;
  for (;;) {
    try {
      const res = await doFetch(health, { signal: AbortSignal.timeout(15_000) });
      if (res.ok) return null;
      last = `http ${res.status}`;
    } catch (e) {
      last = e instanceof Error ? e.name : 'error';
    }
    if (Date.now() > deadline) return `ops api not healthy (${last})`;
    await new Promise((r) => setTimeout(r, 3_000));
  }
}

const PREFIX = `mcp__${OPS_MCP_SERVER_NAME}__`;

interface Block {
  type: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

function blocksOf(m: SDKMessage): Block[] {
  const msg = (m as { message?: { content?: unknown } }).message;
  return Array.isArray(msg?.content) ? (msg.content as Block[]) : [];
}

function textOf(content: unknown): string | undefined {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    const t = (content as { type: string; text?: string }[]).find((c) => c.type === 'text');
    return t?.text;
  }
  return undefined;
}

/**
 * Plan B runtime (AGENT_RUNTIME=sdk): same prompt, same Ops API over MCP, run in
 * the worker with the Claude Agent SDK. Built-in tools are disabled; only the
 * agent's Ops API tools are available and pre-approved.
 */
export async function runWithAgentSdk(opts: SdkRunOptions): Promise<RunReport> {
  const options: Options = {
    model: opts.model,
    ...(opts.effort ? { effort: opts.effort } : {}),
    systemPrompt: opts.systemPrompt,
    tools: [],
    mcpServers: {
      [OPS_MCP_SERVER_NAME]: {
        type: 'http',
        url: opts.opsMcpUrl,
        headers: { Authorization: `Bearer ${opts.opsToken}` },
        // Tools in the turn-1 prompt (no tool search) and startup waits for the connection.
        alwaysLoad: true,
      },
    },
    allowedTools: opts.tools.map((t) => `${PREFIX}${t}`),
    permissionMode: 'dontAsk',
    maxBudgetUsd: opts.budgetUsd,
    maxTurns: opts.maxTurns ?? 40,
  };

  const notHealthy = await warmUpOpsApi(opts);
  if (notHealthy) return emptyReport(notHealthy);

  const uses = new Map<string, Block>();
  let opsStatus: string | null = null;
  let submit: SubmitCall | null = null;
  let result: Extract<SDKMessage, { type: 'result' }> | null = null;
  const runQuery = opts.queryImpl ?? query;

  for await (const m of runQuery({ prompt: opts.message, options })) {
    if (m.type === 'system' && m.subtype === 'init') {
      opsStatus = m.mcp_servers.find((x) => x.name === OPS_MCP_SERVER_NAME)?.status ?? 'missing';
    } else if (m.type === 'assistant') {
      for (const b of blocksOf(m)) {
        if (b.type === 'tool_use' && b.id && b.name?.startsWith(PREFIX)) uses.set(b.id, b);
      }
    } else if (m.type === 'user') {
      for (const b of blocksOf(m)) {
        if (b.type !== 'tool_result' || !b.tool_use_id) continue;
        const use = uses.get(b.tool_use_id);
        const name = use?.name?.slice(PREFIX.length);
        if (!use || !name?.endsWith('_submit_result')) continue;
        let outcome: SubmitCall['outcome'] = null;
        try {
          const parsed: unknown = JSON.parse(textOf(b.content) ?? '');
          if (parsed && typeof parsed === 'object' && 'ok' in parsed)
            outcome = parsed as SubmitCall['outcome'];
        } catch {
          outcome = null;
        }
        const key = use.input?.idempotency_key;
        submit = {
          tool: name,
          idempotencyKey: typeof key === 'string' ? key : null,
          input: use.input ?? {},
          outcome,
          isError: b.is_error === true || outcome?.ok === false,
        };
      }
    } else if (m.type === 'result') {
      result = m;
    }
  }

  let input = 0n;
  let output = 0n;
  let cacheRead = 0n;
  for (const u of Object.values(result?.modelUsage ?? {})) {
    input += BigInt(u.inputTokens);
    output += BigInt(u.outputTokens);
    cacheRead += BigInt(u.cacheReadInputTokens);
  }
  const budget = result?.subtype === 'error_max_budget_usd';
  const opsDown = opsStatus !== null && opsStatus !== 'connected';
  const failed = !result || opsDown || (result.is_error && !budget);
  return {
    runtime: 'sdk',
    sessionId: result?.session_id ?? 'unknown',
    status: budget ? 'budget_reached' : failed ? 'failed' : 'succeeded',
    usage: {
      inputTokens: input,
      outputTokens: output,
      cacheReadTokens: cacheRead,
      webSearches: 0,
      costUsdMicros: usdFloatToMicros(result?.total_cost_usd ?? 0),
      runtimeMs: BigInt(result?.duration_ms ?? 0),
    },
    submit,
    error: !failed
      ? null
      : opsDown
        ? `ops mcp server ${opsStatus} at start`
        : `agent sdk ${result ? result.subtype : 'returned no result'}`,
  };
}

function emptyReport(error: string): RunReport {
  return {
    runtime: 'sdk',
    sessionId: 'unknown',
    status: 'failed',
    usage: {
      inputTokens: 0n,
      outputTokens: 0n,
      cacheReadTokens: 0n,
      webSearches: 0,
      costUsdMicros: 0n,
      runtimeMs: 0n,
    },
    submit: null,
    error,
  };
}
