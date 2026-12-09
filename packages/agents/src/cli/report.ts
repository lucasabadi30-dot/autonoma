import { createSql } from '@autonoma/db';
import { cliArgs, out, requireEnv } from './args.js';

// Usage: agents:report -- --env staging [--limit 5]
// Prints the latest agent_runs with tokens and cost, and the Ops API tool calls
// audited for each run's agent during the run. No inputs, outputs or secrets.
const { values } = cliArgs({ limit: { type: 'string' } });
const limit = Number(values.limit ?? 5);
const sql = createSql(requireEnv('DATABASE_URL'));
try {
  const runs = await sql<
    {
      id: string;
      agent: string;
      runtime: string;
      trigger: string;
      status: string;
      output_valid: boolean | null;
      session_id: string | null;
      deployment_id: string | null;
      input_tokens: string | null;
      output_tokens: string | null;
      cost_usd_micros: string | null;
      error: string | null;
      started_at: Date | null;
      finished_at: Date | null;
    }[]
  >`select id, agent, runtime, trigger, status, output_valid, session_id, deployment_id,
           input_tokens, output_tokens, cost_usd_micros, error, started_at, finished_at
      from agent_runs order by created_at desc limit ${limit}`;
  for (const r of runs) {
    const calls = await sql<{ action: string; status: string }[]>`
      select action, status from audit_log
       where actor = ${`agent:${r.agent}`}
         and created_at between ${r.started_at ?? new Date(0)} and ${r.finished_at ?? new Date()}
       order by created_at`;
    const usd = r.cost_usd_micros === null ? 'n/a' : (Number(r.cost_usd_micros) / 1e6).toFixed(4);
    out(
      [
        `run ${r.id}`,
        `agent=${r.agent} runtime=${r.runtime} trigger=${r.trigger} status=${r.status} valid=${r.output_valid}`,
        `session=${r.session_id ?? '-'} deployment=${r.deployment_id ?? '-'}`,
        `tokens in=${r.input_tokens ?? 'n/a'} out=${r.output_tokens ?? 'n/a'} cost_usd=${usd}`,
        `tools=${calls.map((c) => `${c.action}:${c.status}`).join(',') || 'none'}`,
        ...(r.error ? [`error=${r.error}`] : []),
      ].join(' | '),
    );
  }
} finally {
  await sql.end();
}
