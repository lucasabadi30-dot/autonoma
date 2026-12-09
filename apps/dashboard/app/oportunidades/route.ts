import { createSql } from '@autonoma/db/client';
import {
  checkAccess,
  renderOpportunitiesPage,
  type OpportunityRow,
  type RunRow,
  type SourceStats,
} from '../../src/opportunities';

export const dynamic = 'force-dynamic';

const APPROVAL_THRESHOLD = 65; // packages/config/scoring.yaml (shown for reference only)

const html = (body: string, status: number, extra: Record<string, string> = {}) =>
  new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex',
      ...extra,
    },
  });

export async function GET(req: Request): Promise<Response> {
  const access = checkAccess(req.headers.get('authorization'), process.env.DASHBOARD_PASSWORD);
  if (access === 'not_configured') return html('Panel sin contraseña configurada.', 503);
  if (access === 'unauthorized')
    return html('Acceso restringido.', 401, {
      'www-authenticate': 'Basic realm="AUTONOMA", charset="UTF-8"',
    });
  const url = process.env.DATABASE_URL;
  if (!url) return html('Panel sin base de datos configurada.', 503);
  const sql = createSql(url);
  try {
    const [runs, opps, stats] = await Promise.all([
      sql<RunRow[]>`
        select r.run_ref, r.market, r.kind, r.status, r.cost_usd_micros::text, r.finished_at,
               (select count(*)::int from research_findings f where f.research_run_id = r.id) as findings,
               (select count(distinct s.id)::int from research_findings f
                  join sources s on s.id = any(f.source_ids) and s.verify_status = 'verified'
                 where f.research_run_id = r.id) as verified_sources
        from research_runs r where r.run_ref is not null
        order by r.started_at desc limit 20`,
      sql<OpportunityRow[]>`
        select o.key, o.title, n.name as niche, o.total_score::text, o.status, o.risk_flags,
               o.scores, cardinality(o.source_ids) as sources, o.updated_at
        from opportunities o left join niches n on n.id = o.niche_id
        order by o.total_score desc, o.updated_at desc limit 30`,
      sql<SourceStats[]>`
        select verify_status as status, count(*)::int as n from sources group by 1 order by 2 desc`,
    ]);
    return html(renderOpportunitiesPage(runs, opps, stats, APPROVAL_THRESHOLD), 200);
  } finally {
    await sql.end();
  }
}
