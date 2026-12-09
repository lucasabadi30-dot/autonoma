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
  const research = await sql<
    {
      run_ref: string;
      market: string;
      status: string;
      findings: number;
      verified: number;
      over25: number;
      cost: string | null;
    }[]
  >`select r.run_ref, r.market, r.status, r.cost_usd_micros::text as cost,
           (select count(*)::int from research_findings f where f.research_run_id = r.id) as findings,
           (select count(distinct s.id)::int from research_findings f
              join sources s on s.id = any(f.source_ids) and s.verify_status = 'verified'
             where f.research_run_id = r.id) as verified,
           (select count(*)::int from research_findings f
              join sources s on s.id = any(f.source_ids)
             where f.research_run_id = r.id
               and array_length(regexp_split_to_array(trim(s.excerpt), '[[:space:]]+'), 1) > 25) as over25
      from research_runs r where r.run_ref is not null
      order by r.started_at desc limit ${limit}`;
  for (const r of research)
    out(
      `research ${r.run_ref} | market=${r.market} status=${r.status} findings=${r.findings} ` +
        `verified_sources=${r.verified} excerpts_over_25_words=${r.over25} ` +
        `cost_usd=${r.cost === null ? 'n/a' : (Number(r.cost) / 1e6).toFixed(4)}`,
    );
  const opps = await sql<
    {
      key: string;
      total: string;
      status: string;
      dims: number;
      sources: number;
      run: string | null;
    }[]
  >`select o.key, o.total_score::text as total, o.status,
           (select count(*)::int from jsonb_object_keys(o.scores)) as dims,
           cardinality(o.source_ids) as sources, r.run_ref as run
      from opportunities o left join research_runs r on r.id = o.research_run_id
      order by o.updated_at desc limit ${limit * 2}`;
  for (const o of opps)
    out(
      `opportunity ${o.key} | total=${o.total} status=${o.status} dimensions=${o.dims} ` +
        `sources=${o.sources} run=${o.run ?? '-'}`,
    );
} finally {
  await sql.end();
}
