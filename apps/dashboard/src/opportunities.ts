import { createHash, timingSafeEqual } from 'node:crypto';

/** Basic auth against DASHBOARD_PASSWORD (any user name); fails closed without a password. */
export function checkAccess(
  authorization: string | null,
  password: string | undefined,
): 'ok' | 'unauthorized' | 'not_configured' {
  if (!password || password.length < 12) return 'not_configured';
  const m = /^Basic ([A-Za-z0-9+/=]+)$/.exec(authorization ?? '');
  if (!m) return 'unauthorized';
  const decoded = Buffer.from(m[1]!, 'base64').toString('utf8');
  const given = decoded.slice(decoded.indexOf(':') + 1);
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(password).digest();
  return timingSafeEqual(a, b) ? 'ok' : 'unauthorized';
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

export interface RunRow {
  run_ref: string;
  market: string;
  kind: string;
  status: string;
  findings: number;
  verified_sources: number;
  cost_usd_micros: string | null;
  finished_at: Date | null;
}

export interface OpportunityRow {
  key: string | null;
  title: string;
  niche: string | null;
  total_score: string;
  status: string;
  risk_flags: string[];
  scores: Record<string, { value: number; effective: number; weight: number }>;
  sources: number;
  updated_at: Date;
}

export interface SourceStats {
  status: string | null;
  n: number;
}

const fmtDate = (d: Date | null) =>
  d
    ? new Intl.DateTimeFormat('es-AR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'America/Argentina/Buenos_Aires',
      }).format(d)
    : '—';

const usd = (micros: string | null) =>
  micros === null ? '—' : `US$ ${(Number(micros) / 1e6).toFixed(2)}`;

/** Server-rendered, script-free page: data only, every value escaped. */
export function renderOpportunitiesPage(
  runs: RunRow[],
  opps: OpportunityRow[],
  stats: SourceStats[],
  threshold: number,
): string {
  const runRows = runs
    .map(
      (r) =>
        `<tr><td>${escapeHtml(fmtDate(r.finished_at))}</td><td>${escapeHtml(r.market)}</td><td><code>${escapeHtml(r.run_ref)}</code></td>` +
        `<td>${escapeHtml(r.status)}</td><td>${r.findings}</td><td>${r.verified_sources}</td><td>${escapeHtml(usd(r.cost_usd_micros))}</td></tr>`,
    )
    .join('');
  const oppRows = opps
    .map((o) => {
      const total = Number(o.total_score);
      const dims = Object.entries(o.scores)
        .map(([k, v]) => `${escapeHtml(k)} ${escapeHtml(v.effective)}`)
        .join(' · ');
      return (
        `<tr><td><strong>${escapeHtml(total.toFixed(1))}</strong>${total >= threshold ? ' ✅' : ''}</td>` +
        `<td>${escapeHtml(o.title)}<br><small>${escapeHtml(o.niche)} · <code>${escapeHtml(o.key)}</code></small></td>` +
        `<td>${escapeHtml(o.status)}</td><td>${escapeHtml(o.risk_flags.join(', ') || '—')}</td>` +
        `<td>${o.sources}</td><td><small>${dims}</small></td><td>${escapeHtml(fmtDate(o.updated_at))}</td></tr>`
      );
    })
    .join('');
  const statLine = stats
    .map((s) => `${escapeHtml(s.status ?? 'sin verificar')}: ${s.n}`)
    .join(' · ');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Oportunidades · AUTÓNOMA</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;color:#111}table{border-collapse:collapse;width:100%;margin:1rem 0 2rem}
th,td{border-bottom:1px solid #ddd;padding:.4rem .5rem;text-align:left;vertical-align:top}th{background:#f5f5f5}small{color:#555}</style>
</head><body>
<h1>Oportunidades</h1>
<p>Umbral de aprobación: ${escapeHtml(threshold)}. Puntajes calculados por el sistema con la rúbrica (§10.7); la decisión es del CEO.</p>
<table><thead><tr><th>Total</th><th>Oportunidad</th><th>Estado</th><th>Riesgos</th><th>Fuentes</th><th>Dimensiones (efectivo 0–10)</th><th>Actualizada</th></tr></thead>
<tbody>${oppRows || '<tr><td colspan="7">Todavía no hay oportunidades.</td></tr>'}</tbody></table>
<h2>Corridas de investigación</h2>
<table><thead><tr><th>Cierre</th><th>Mercado</th><th>Corrida</th><th>Estado</th><th>Hallazgos</th><th>Fuentes verificadas</th><th>Costo</th></tr></thead>
<tbody>${runRows || '<tr><td colspan="7">Todavía no hay corridas.</td></tr>'}</tbody></table>
<p><small>Fuentes por estado de verificación: ${statLine || '—'}</small></p>
</body></html>`;
}
