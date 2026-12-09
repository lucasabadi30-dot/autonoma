import type { AppConfig } from '@autonoma/config';
import { issueAgentToken, revokeAgentToken } from '@autonoma/db';
import type {
  ManagedAgentRunner,
  RunReport,
  RunStatus,
  SdkRunOptions,
  SubmitCall,
} from '@autonoma/integration-anthropic';
import { newId } from '@autonoma/shared';
import type { createLogger } from '@autonoma/shared';
import type { Sql, TransactionSql } from 'postgres';
import { agentScopes } from '@autonoma/config';
import { opsMcpUrl, parseAgentResourceName, type AutonomaEnv } from './names.js';
import { systemPromptFor } from './render.js';
import type { AgentSources } from './sources.js';

type Db = Sql | TransactionSql;

/** The part of ManagedAgentRunner the lifecycle needs (fakes in tests). */
export type ManagedPort = Pick<ManagedAgentRunner, 'start' | 'collect' | 'nudgeSubmit'>;

/** Resolves the Managed Agents IDs `ant apply` created for an agent (by name, ADR-0006). */
export interface ResourceResolver {
  resolve(agent: string): Promise<{ agentId: string; environmentId: string; vaultId: string }>;
}

export interface RunsDeps {
  sql: Sql;
  env: AutonomaEnv;
  config: Pick<AppConfig, 'agents' | 'models'>;
  log: ReturnType<typeof createLogger>;
}

export interface RunRequest {
  agent: string;
  /** cron | event:<name> | manual | deployment */
  trigger: string;
  message: string;
  input?: Record<string, unknown>;
}

interface AgentRunRow {
  id: string;
  agent: string;
  runtime: 'managed' | 'sdk';
  status: RunStatus;
  nudged_at: Date | null;
  started_at: Date;
}

/** Clock tolerance between Anthropic's session timestamps and the database. */
const SUBMIT_CLOCK_SKEW_MS = 60_000;

function agentDef(config: RunsDeps['config'], agent: string) {
  const def = config.agents.agents[agent];
  if (!def) throw new Error(`unknown agent ${agent}`);
  return def;
}

/** Launch a Managed Agents session; the agent_runs row exists before the session does. */
export async function startManagedRun(
  deps: RunsDeps & { managed: ManagedPort; resolver: ResourceResolver },
  req: RunRequest,
): Promise<{ agentRunId: string; sessionId: string }> {
  const def = agentDef(deps.config, req.agent);
  const ids = await deps.resolver.resolve(req.agent);
  const agentRunId = newId();
  await deps.sql`
    insert into agent_runs (id, agent, runtime, trigger, input, status, started_at)
    values (${agentRunId}, ${req.agent}, 'managed', ${req.trigger},
            ${deps.sql.json((req.input ?? {}) as never)}, 'running', now())`;
  try {
    const { sessionId } = await deps.managed.start({
      agentId: ids.agentId,
      environmentId: ids.environmentId,
      vaultIds: [ids.vaultId],
      budgetUsd: def.budget_usd_per_session,
      message: req.message,
      title: `${req.agent} · ${req.trigger}`,
      metadata: {
        agent_run_id: agentRunId,
        autonoma_agent: req.agent,
        autonoma_trigger: req.trigger,
      },
    });
    await deps.sql`update agent_runs set session_id = ${sessionId}
                   where id = ${agentRunId} and session_id is null`;
    deps.log.info({ agentRunId, sessionId, agent: req.agent }, 'agent session started');
    return { agentRunId, sessionId };
  } catch (e) {
    await deps.sql`update agent_runs set status = 'failed', error = ${errorText(e)}, finished_at = now()
                   where id = ${agentRunId}`;
    throw e;
  }
}

export interface SubmitCheck {
  valid: boolean;
  output: unknown;
  reason: string | null;
}

/**
 * ADR-0002 D5 / §8.1: a run's output is valid only if the agent's own submit tool was called
 * with an idempotency_key AND the Ops API recorded that exact call as `ok` for this agent.
 * The stored output is the server-validated input from audit_log, never the transcript.
 * The audited call must belong to this run (recorded after it started): a key reused
 * from an earlier run is answered by the Ops API as a replay and proves nothing.
 */
export async function checkSubmit(
  db: Db,
  agent: string,
  submitTool: string,
  submit: SubmitCall | null,
  runStartedAt: Date,
): Promise<SubmitCheck> {
  if (!submit) return { valid: false, output: null, reason: `no ${submitTool} call` };
  if (submit.tool !== submitTool)
    return { valid: false, output: null, reason: `submitted with ${submit.tool}` };
  if (!submit.idempotencyKey)
    return { valid: false, output: null, reason: 'submit without idempotency_key' };
  const rows = await db<{ input: unknown }[]>`
    select input from audit_log
    where action = ${submitTool} and idempotency_key = ${submit.idempotencyKey}
      and actor = ${`agent:${agent}`} and status = 'ok'
      and created_at >= ${new Date(runStartedAt.getTime() - SUBMIT_CLOCK_SKEW_MS)}`;
  const row = rows[0];
  if (!row)
    return {
      valid: false,
      output: null,
      reason: 'submit not recorded as ok by the Ops API during this run',
    };
  return { valid: true, output: row.input, reason: null };
}

async function raiseAlert(
  db: Db,
  severity: 'info' | 'warn' | 'critical',
  code: string,
  message: string,
  context: Record<string, unknown>,
): Promise<void> {
  await db`insert into alerts (id, severity, code, message, context)
           values (${newId()}, ${severity}, ${code}, ${message}, ${db.json(context as never)})`;
}

function errorText(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).slice(0, 1000);
}

/** Write the final (or interim, while running) state of a run from its report. */
async function applyReport(
  db: Db,
  row: AgentRunRow,
  report: RunReport,
  check: SubmitCheck | null,
  status: RunStatus,
  error: string | null,
): Promise<void> {
  const u = report.usage;
  const final = status !== 'running';
  await db`
    update agent_runs set
      status = ${status},
      input_tokens = ${u.inputTokens}, output_tokens = ${u.outputTokens},
      cache_read_tokens = ${u.cacheReadTokens}, web_searches = ${u.webSearches},
      cost_usd_micros = ${u.costUsdMicros}, runtime_ms = ${u.runtimeMs},
      deployment_id = coalesce(deployment_id, ${report.session?.deploymentId ?? null}),
      output = ${check?.valid ? db.json(check.output as never) : null},
      output_valid = ${final ? (check?.valid ?? false) : null},
      error = ${error},
      finished_at = ${final ? db`now()` : null}
    where id = ${row.id}`;
  if (status === 'budget_reached')
    await raiseAlert(db, 'warn', 'agent_budget_reached', `${row.agent} alcanzó su presupuesto`, {
      agent_run_id: row.id,
      session_id: report.sessionId,
    });
  else if (status === 'failed')
    await raiseAlert(
      db,
      'warn',
      'agent_run_failed',
      `${row.agent} falló: ${error ?? 'sin detalle'}`,
      {
        agent_run_id: row.id,
        session_id: report.sessionId,
      },
    );
  else if (status === 'requires_action')
    await raiseAlert(
      db,
      'warn',
      'agent_requires_action',
      `${row.agent} quedó esperando una confirmación`,
      { agent_run_id: row.id, session_id: report.sessionId },
    );
}

export type FinalizeOutcome =
  | { outcome: 'ignored'; reason: string }
  | { outcome: 'already_final'; agentRunId: string }
  | { outcome: 'running'; agentRunId: string }
  | { outcome: 'nudged'; agentRunId: string }
  | { outcome: 'finalized'; agentRunId: string; status: RunStatus; outputValid: boolean };

/**
 * Close a Managed Agents session (webhook or reconcile; idempotent and safe to run twice).
 * Sessions started by a scheduled deployment get their agent_runs row here.
 */
export async function finalizeSession(
  deps: RunsDeps & { managed: ManagedPort },
  sessionId: string,
): Promise<FinalizeOutcome> {
  const report = await deps.managed.collect(sessionId);
  const owner = parseAgentResourceName(report.session?.agentName);
  if (!owner || owner.env !== deps.env)
    return { outcome: 'ignored', reason: 'session of another system or environment' };
  const def = deps.config.agents.agents[owner.agent];
  if (!def) return { outcome: 'ignored', reason: `agent ${owner.agent} not in agents.yaml` };
  const meta = report.session?.metadata ?? {};

  const result = await deps.sql.begin(async (tx): Promise<FinalizeOutcome> => {
    // Link the row the launcher created (metadata) or create one for a deployment run.
    if (meta.agent_run_id) {
      await tx`update agent_runs set session_id = ${sessionId}
               where id = ${meta.agent_run_id} and session_id is null and agent = ${owner.agent}`;
    }
    await tx`
      insert into agent_runs (id, agent, runtime, session_id, deployment_id, trigger, input, status, started_at)
      values (${newId()}, ${owner.agent}, 'managed', ${sessionId}, ${report.session?.deploymentId ?? null},
              ${meta.autonoma_trigger ?? (report.session?.deploymentId ? 'deployment' : 'manual')},
              ${tx.json({ metadata: meta } as never)}, 'running',
              coalesce(${report.session?.createdAt ?? null}::timestamptz, now()))
      on conflict (session_id) where session_id is not null do nothing`;
    const rows = await tx<AgentRunRow[]>`
      select id, agent, runtime, status, nudged_at,
             coalesce(started_at, created_at) as started_at from agent_runs
      where session_id = ${sessionId} for update`;
    const row = rows[0];
    if (!row) throw new Error(`agent_runs row for ${sessionId} vanished`);
    if (row.status !== 'running') return { outcome: 'already_final', agentRunId: row.id };

    if (report.status === 'running') {
      await applyReport(tx, row, report, null, 'running', null);
      return { outcome: 'running', agentRunId: row.id };
    }

    const check = await checkSubmit(
      tx,
      owner.agent,
      def.submit_tool,
      report.submit,
      row.started_at,
    );
    if (report.status === 'succeeded' && !check.valid && row.nudged_at === null) {
      await deps.managed.nudgeSubmit(sessionId, def.submit_tool);
      await tx`update agent_runs set nudged_at = now() where id = ${row.id}`;
      await applyReport(tx, row, report, null, 'running', null);
      deps.log.warn(
        { sessionId, reason: check.reason },
        'agent ended without a valid submit; nudged',
      );
      return { outcome: 'nudged', agentRunId: row.id };
    }

    const status: RunStatus =
      report.status === 'succeeded' && !check.valid ? 'failed' : report.status;
    const error =
      status === 'failed'
        ? (report.error ?? `no valid ${def.submit_tool}: ${check.reason ?? 'unknown'}`)
        : null;
    await applyReport(tx, row, report, check, status, error);
    return { outcome: 'finalized', agentRunId: row.id, status, outputValid: check.valid };
  });
  deps.log.info({ sessionId, ...result }, 'agent session finalize');
  return result;
}

/**
 * Safety net for missed webhooks (every 10 min): re-finalize running managed runs, adopt
 * recent sessions of our agents that have no final row (deployment runs), and fail runs
 * whose session never started.
 */
export async function reconcileManagedRuns(
  deps: RunsDeps & {
    managed: ManagedPort;
    /** Recent sessions (e.g. last 24 h) as id + agent name, from sessions.list. */
    recentSessions: () => AsyncIterable<{ id: string; agentName: string | null }>;
  },
): Promise<{ checked: number; finalized: number; failedToStart: number; errors: number }> {
  const stats = { checked: 0, finalized: 0, failedToStart: 0, errors: 0 };
  const stale = await deps.sql`
    update agent_runs set status = 'failed', error = 'session never started', finished_at = now()
    where runtime = 'managed' and status = 'running' and session_id is null
      and started_at < now() - interval '15 minutes'
    returning id`;
  stats.failedToStart = stale.length;

  const ids = new Set<string>();
  const running = await deps.sql<{ session_id: string }[]>`
    select session_id from agent_runs
    where runtime = 'managed' and status = 'running' and session_id is not null`;
  for (const r of running) ids.add(r.session_id);
  for await (const s of deps.recentSessions()) {
    const owner = parseAgentResourceName(s.agentName);
    if (owner?.env === deps.env) ids.add(s.id);
  }
  const finals = new Set(
    (
      await deps.sql<{ session_id: string }[]>`
        select session_id from agent_runs
        where session_id = any(${[...ids]}) and status <> 'running'`
    ).map((r) => r.session_id),
  );
  for (const id of ids) {
    if (finals.has(id)) continue;
    stats.checked++;
    try {
      const r = await finalizeSession(deps, id);
      if (r.outcome === 'finalized') stats.finalized++;
    } catch (e) {
      stats.errors++;
      deps.log.error({ sessionId: id, err: errorText(e) }, 'reconcile finalize failed');
    }
  }
  return stats;
}

/**
 * Same flow on the Agent SDK runtime (AGENT_RUNTIME=sdk): an ephemeral Ops API token is
 * minted for this run only and revoked afterwards; it never leaves this process except in
 * the MCP Authorization header.
 */
export async function runSdkAgent(
  deps: RunsDeps & {
    sources: AgentSources;
    opsApiUrl: string;
    tokenSalt: string;
    runSdk: (opts: SdkRunOptions) => Promise<RunReport>;
  },
  req: RunRequest,
): Promise<{ agentRunId: string; status: RunStatus; outputValid: boolean }> {
  const def = agentDef(deps.config, req.agent);
  const model = deps.config.models.llm[def.model];
  if (!model) throw new Error(`model alias ${def.model} missing`);
  const scopes = agentScopes(deps.config.agents, req.agent);
  const agentRunId = newId();
  const [inserted] = await deps.sql<{ started_at: Date }[]>`
    insert into agent_runs (id, agent, runtime, trigger, input, status, started_at)
    values (${agentRunId}, ${req.agent}, 'sdk', ${req.trigger},
            ${deps.sql.json((req.input ?? {}) as never)}, 'running', now())
    returning started_at`;
  const row: AgentRunRow = {
    id: agentRunId,
    agent: req.agent,
    runtime: 'sdk',
    status: 'running',
    nudged_at: null,
    started_at: inserted!.started_at,
  };
  const token = await issueAgentToken(
    deps.sql,
    deps.tokenSalt,
    req.agent,
    scopes,
    `sdk run ${agentRunId}`,
  );
  let report: RunReport;
  try {
    report = await deps.runSdk({
      model: model.model,
      ...(model.effort ? { effort: model.effort } : {}),
      systemPrompt: systemPromptFor(deps.sources, deps.config, deps.env, req.agent),
      message: req.message,
      budgetUsd: def.budget_usd_per_session,
      opsMcpUrl: opsMcpUrl(deps.opsApiUrl),
      opsToken: token.token,
      tools: scopes,
    });
  } catch (e) {
    await revokeAgentToken(deps.sql, token.id);
    await deps.sql`update agent_runs set status = 'failed', error = ${errorText(e)}, finished_at = now()
                   where id = ${agentRunId}`;
    await raiseAlert(deps.sql, 'warn', 'agent_run_failed', `${req.agent} (sdk) falló`, {
      agent_run_id: agentRunId,
    });
    throw e;
  }
  await revokeAgentToken(deps.sql, token.id);
  return deps.sql.begin(async (tx) => {
    await tx`update agent_runs set session_id = ${report.sessionId || null} where id = ${agentRunId}`;
    const check = await checkSubmit(tx, req.agent, def.submit_tool, report.submit, row.started_at);
    const status: RunStatus =
      report.status === 'succeeded' && !check.valid ? 'failed' : report.status;
    const error =
      status === 'failed'
        ? (report.error ?? `no valid ${def.submit_tool}: ${check.reason ?? 'unknown'}`)
        : null;
    await applyReport(tx, row, report, check, status, error);
    return { agentRunId, status, outputValid: check.valid };
  });
}
