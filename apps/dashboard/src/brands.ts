import { escapeHtml } from './opportunities';

/** Brand columns the owner can fill from a task (whitelist: the key picks the column). */
export const FIELD_COLUMNS = {
  meta_page_id: 'meta_page_id',
  meta_pixel_id: 'meta_pixel_id',
  instagram_user_id: 'instagram_user_id',
} as const;
export type FieldKey = keyof typeof FIELD_COLUMNS;

export interface TaskField {
  key: FieldKey;
  label: string;
  pattern: string;
  hint: string;
  required: boolean;
}

export interface TaskRow {
  id: string;
  brand_id: string;
  kind: string;
  title: string;
  instructions_md: string;
  status: string;
  fields: TaskField[];
  values: Record<string, string> | null;
}

export interface BrandRow {
  id: string;
  slug: string;
  name: string;
  status: string;
  subdomain: string | null;
  niche: string | null;
  products: number;
  identity: {
    tagline?: string;
    palette?: Record<string, string>;
    fonts?: { heading: string; body: string };
  };
  meta_page_id: string | null;
  meta_pixel_id: string | null;
  instagram_user_id: string | null;
  has_kit: boolean;
}

/**
 * A form post must come from the panel itself (Basic auth is sent automatically by the browser,
 * so a cross-site form could otherwise submit with the owner's credentials).
 */
export function sameOrigin(origin: string | null, requestUrl: string): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(requestUrl).origin;
  } catch {
    return false;
  }
}

export type Submission =
  { ok: true; values: Partial<Record<FieldKey, string>> } | { ok: false; error: string };

/** Validates what the owner typed against the task's own fields (keys outside them are ignored). */
export function validateSubmission(fields: TaskField[], form: FormData): Submission {
  const values: Partial<Record<FieldKey, string>> = {};
  for (const f of fields) {
    if (!(f.key in FIELD_COLUMNS)) return { ok: false, error: `campo desconocido: ${f.key}` };
    const raw = form.get(f.key);
    const v = typeof raw === 'string' ? raw.trim() : '';
    if (!v) {
      if (f.required) return { ok: false, error: `Falta «${f.label}».` };
      continue;
    }
    if (!new RegExp(f.pattern).test(v))
      return { ok: false, error: `«${f.label}» no tiene el formato esperado (${f.hint}).` };
    values[f.key] = v;
  }
  return { ok: true, values };
}

/** Bold and inline code from the task instructions, after escaping everything. */
export function miniMarkdown(md: string): string {
  return escapeHtml(md)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

const HEX = /^#[0-9a-f]{6}$/i;

function swatches(palette: Record<string, string> | undefined): string {
  return Object.entries(palette ?? {})
    .filter(([, v]) => HEX.test(v))
    .map(
      ([k, v]) =>
        `<span class="sw" title="${escapeHtml(k)} ${escapeHtml(v)}" style="background:${v}"></span>`,
    )
    .join('');
}

function taskHtml(t: TaskRow): string {
  if (t.status !== 'open') {
    const vals = Object.entries(t.values ?? {})
      .map(([k, v]) => `${escapeHtml(k)}: <code>${escapeHtml(v)}</code>`)
      .join(' · ');
    return `<li>✅ ${escapeHtml(t.title)}${vals ? ` <small>(${vals})</small>` : ''}</li>`;
  }
  const inputs = t.fields
    .map(
      (f) =>
        `<label>${escapeHtml(f.label)}${f.required ? '' : ' (opcional)'} ` +
        `<input name="${escapeHtml(f.key)}" pattern="${escapeHtml(f.pattern)}" ${f.required ? 'required' : ''} ` +
        `placeholder="${escapeHtml(f.hint)}" autocomplete="off"></label>`,
    )
    .join(' ');
  return `<li><details><summary><strong>${escapeHtml(t.title)}</strong></summary>
<div class="ins">${miniMarkdown(t.instructions_md)}</div>
<form method="post" action="/marcas"><input type="hidden" name="task_id" value="${escapeHtml(t.id)}">
${inputs} <button type="submit">Listo</button></form></details></li>`;
}

/** Server-rendered, script-free page; every value from the database is escaped. */
export function renderBrandsPage(
  brands: BrandRow[],
  tasks: TaskRow[],
  houseDomain: string | null,
  flash: { kind: 'ok' | 'error'; text: string } | null = null,
): string {
  const cards = brands
    .map((b) => {
      const own = tasks.filter((t) => t.brand_id === b.id);
      const open = own.filter((t) => t.status === 'open').length;
      const site = b.subdomain && houseDomain ? `${b.subdomain}.${houseDomain}` : null;
      const ids = [
        ['Página', b.meta_page_id],
        ['Píxel', b.meta_pixel_id],
        ['Instagram', b.instagram_user_id],
      ]
        .map(([k, v]) => `${k}: ${v ? `<code>${escapeHtml(v)}</code>` : '—'}`)
        .join(' · ');
      return `<section class="card"><h2>${escapeHtml(b.name)} <small>${escapeHtml(b.status)}</small></h2>
<p>${escapeHtml(b.identity.tagline ?? '')}</p>
<p>${swatches(b.identity.palette)} <small>${escapeHtml(b.identity.fonts?.heading ?? '')} / ${escapeHtml(b.identity.fonts?.body ?? '')}</small></p>
<p><small>Nicho: ${escapeHtml(b.niche ?? '—')} · Productos: ${b.products} · Sitio: ${site ? `<code>${escapeHtml(site)}</code>` : '—'}</small></p>
<p><small>${ids}</small></p>
<p>${b.has_kit ? `<a href="/marcas/kit?brand=${escapeHtml(b.id)}">Descargar kit (ZIP)</a>` : '<small>Kit sin guardar.</small>'}</p>
<h3>Tareas${open ? ` pendientes: ${open}` : ''}</h3><ul>${own.map(taskHtml).join('') || '<li>Sin tareas.</li>'}</ul></section>`;
    })
    .join('');
  const msg = flash ? `<p class="${flash.kind}">${escapeHtml(flash.text)}</p>` : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Marcas · AUTÓNOMA</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;color:#111;max-width:60rem}.card{border:1px solid #ddd;border-radius:8px;padding:1rem;margin:1rem 0}
.sw{display:inline-block;width:1.4rem;height:1.4rem;border:1px solid #0002;border-radius:4px;margin-right:.2rem;vertical-align:middle}
.ins{white-space:pre-line;background:#fafafa;padding:.6rem;margin:.5rem 0}small{color:#555}.ok{color:#1b5e20}.error{color:#b3261e}
input{padding:.3rem;margin:.2rem}form{margin:.4rem 0}</style>
</head><body>
<h1>Marcas</h1>
<p>Las crea el diseñador de marca cuando ningún nicho existente encaja (regla 13.1). Lo que necesita de vos está en las tareas de cada una.</p>
${msg}
${cards || '<p>Todavía no hay marcas.</p>'}
</body></html>`;
}
