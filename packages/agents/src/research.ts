import type { Sql } from 'postgres';
import type { RunRequest } from './runs.js';

export interface PendingAnalysis {
  arRunRef: string;
  usRunRef: string | null;
  /** Failed analyst attempts so far (one retry at most: spend is bounded). */
  attempt: number;
}

const MAX_ANALYSIS_ATTEMPTS = 2;

/**
 * ADR-0009: the opportunity analyst runs once per completed AR research run (the AR run builds
 * on the latest US run). A run is pending until an opportunity-analyst agent_run names it.
 */
export async function pendingAnalyses(sql: Sql, withinHours = 36): Promise<PendingAnalysis[]> {
  const rows = await sql<{ ar: string; us: string | null; failed: number }[]>`
    select r.run_ref as ar,
           (select count(*)::int from agent_runs a
             where a.agent = 'opportunity-analyst' and a.input->>'research_run_ref' = r.run_ref
               and a.status = 'failed') as failed,
           (select u.run_ref from research_runs u
             where u.market = 'US' and u.status = 'completed' and u.finished_at <= r.finished_at
             order by u.finished_at desc limit 1) as us
    from research_runs r
    where r.market = 'AR' and r.status = 'completed' and r.run_ref is not null
      and r.agent = 'market-researcher'
      and r.finished_at > now() - make_interval(hours => ${withinHours})
      and not exists (
        select 1 from agent_runs a
        where a.agent = 'opportunity-analyst' and a.input->>'research_run_ref' = r.run_ref
          and a.status <> 'failed')
    order by r.finished_at`;
  return rows
    .filter((r) => r.failed < MAX_ANALYSIS_ATTEMPTS)
    .map((r) => ({ arRunRef: r.ar, usRunRef: r.us, attempt: r.failed }));
}

export function analysisRequest(p: PendingAnalysis): RunRequest {
  const us = p.usRunRef
    ? `La corrida de EE.UU. más reciente es ${p.usRunRef}.`
    : 'No hay corrida de EE.UU. reciente: usá research_list_findings con market "US".';
  return {
    agent: 'opportunity-analyst',
    trigger: 'event:research_run_finished',
    message:
      `Analizá la corrida de investigación AR ${p.arRunRef} (research_run_ref para tus herramientas y tu resultado). ` +
      `${us} Puntuá de 3 a 5 oportunidades con evidencia cruzada.`,
    input: { research_run_ref: p.arRunRef, us_run_ref: p.usRunRef },
  };
}

/** Copy session and cost from the researcher's agent_runs to its research_runs (by run_ref). */
export async function linkResearchRuns(sql: Sql): Promise<number> {
  const rows = await sql`
    update research_runs r set agent_session_id = a.session_id, cost_usd_micros = a.cost_usd_micros
    from agent_runs a
    where a.agent = 'market-researcher' and a.output_valid and a.output->>'run_ref' = r.run_ref
      and (r.agent_session_id is distinct from a.session_id
           or r.cost_usd_micros is distinct from a.cost_usd_micros)
    returning r.id`;
  return rows.length;
}
