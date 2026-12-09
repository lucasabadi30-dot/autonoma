import Anthropic from '@anthropic-ai/sdk';
import { loadConfig } from '@autonoma/config';
import { createSql } from '@autonoma/db';
import { ManagedAgentRunner } from '@autonoma/integration-anthropic';
import { createLogger } from '@autonoma/shared';
import { finalizeSession } from '../runs.js';
import { cliArgs, out, requireEnv } from './args.js';

// Usage: agents:deployment-run -- --env staging --agent smoke --deployment smoke-daily [--wait-minutes 20]
// Fires a scheduled deployment now (POST /v1/deployments/{id}/run) and waits until
// its session is adopted and finalized in agent_runs (trigger = deployment).
const { values, env } = cliArgs({
  agent: { type: 'string' },
  deployment: { type: 'string' },
  'wait-minutes': { type: 'string' },
});
const waitMs = Number(values['wait-minutes'] ?? 20) * 60_000;
const agent = values.agent as string | undefined;
const deployment = values.deployment as string | undefined;
if (!agent || !deployment) throw new Error('--agent and --deployment are required');
const name = `autonoma-${env}-${agent}-${deployment}`;
const client = new Anthropic();
const sql = createSql(requireEnv('DATABASE_URL'));
const deps = { sql, env, config: loadConfig(), log: createLogger('agents-cli') };
try {
  let deploymentId: string | undefined;
  for await (const d of client.beta.deployments.list()) {
    if (d.name === name) deploymentId = d.id;
  }
  if (!deploymentId) throw new Error(`deployment ${name} not found: run ant apply first`);
  let run = await client.beta.deployments.run(deploymentId);
  out(`deployment ${name} (${deploymentId}) run ${run.id}`);
  const deadline = Date.now() + waitMs;
  while (!run.session_id) {
    if (run.error) throw new Error(`deployment run failed: ${JSON.stringify(run.error)}`);
    if (Date.now() > deadline) throw new Error(`deployment run ${run.id} has no session`);
    await new Promise((r) => setTimeout(r, 5_000));
    run = await client.beta.deploymentRuns.retrieve(run.id);
  }
  out(`session ${run.session_id}`);
  const managed = new ManagedAgentRunner(client);
  for (;;) {
    await new Promise((r) => setTimeout(r, 15_000));
    const r = await finalizeSession({ ...deps, managed }, run.session_id);
    if (r.outcome === 'finalized' || r.outcome === 'already_final' || r.outcome === 'ignored') {
      out(JSON.stringify(r));
      break;
    }
    if (Date.now() > deadline) throw new Error(`session ${run.session_id} still ${r.outcome}`);
  }
} finally {
  await sql.end();
}
