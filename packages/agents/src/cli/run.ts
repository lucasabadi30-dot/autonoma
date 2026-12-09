import Anthropic from '@anthropic-ai/sdk';
import { loadConfig } from '@autonoma/config';
import { createSql } from '@autonoma/db';
import { ManagedAgentRunner, runWithAgentSdk } from '@autonoma/integration-anthropic';
import { createLogger } from '@autonoma/shared';
import { createResolver } from '../resolver.js';
import { finalizeSession, runSdkAgent, startManagedRun } from '../runs.js';
import { loadAgentSources } from '../sources.js';
import { cliArgs, out, requireEnv } from './args.js';

// Usage: agents:run -- --env staging --agent smoke [--message "..."] [--runtime managed|sdk]
// Manual trigger (Etapa 2): starts a run and waits until it is finalized in agent_runs.
const { values, env } = cliArgs({
  agent: { type: 'string' },
  message: { type: 'string' },
  runtime: { type: 'string' },
});
const agent = values.agent as string;
if (!agent) throw new Error('--agent is required');
const runtime = (values.runtime as string | undefined) ?? process.env.AGENT_RUNTIME ?? 'managed';
// A unique reference per manual run, so its effects (and idempotency keys) are its own.
const message =
  (values.message as string | undefined) ??
  `Corrida manual de ${agent}. Referencia de corrida: manual-${Date.now().toString(36)}.`;
const config = loadConfig();
const log = createLogger('agents-cli');
const sql = createSql(requireEnv('DATABASE_URL'));
const deps = { sql, env, config, log };
try {
  if (runtime === 'sdk') {
    const r = await runSdkAgent(
      {
        ...deps,
        sources: loadAgentSources(),
        opsApiUrl: requireEnv('OPS_API_URL'),
        tokenSalt: requireEnv('OPS_API_TOKEN_SALT'),
        runSdk: runWithAgentSdk,
      },
      { agent, trigger: 'manual', message },
    );
    out(JSON.stringify(r));
  } else {
    const client = new Anthropic();
    const web = new Set(
      Object.entries(config.agents.agents)
        .filter(([, d]) => d.web !== false)
        .map(([n]) => n),
    );
    const managed = new ManagedAgentRunner(client);
    const { agentRunId, sessionId } = await startManagedRun(
      { ...deps, managed, resolver: createResolver(client, env, web) },
      { agent, trigger: 'manual', message },
    );
    out(`agent_run ${agentRunId} session ${sessionId}`);
    const deadline = Date.now() + 20 * 60_000;
    for (;;) {
      await new Promise((r) => setTimeout(r, 15_000));
      const r = await finalizeSession({ ...deps, managed }, sessionId);
      if (r.outcome === 'finalized' || r.outcome === 'already_final' || r.outcome === 'ignored') {
        out(JSON.stringify(r));
        break;
      }
      if (Date.now() > deadline) throw new Error(`session ${sessionId} still ${r.outcome}`);
    }
  }
} finally {
  await sql.end();
}
