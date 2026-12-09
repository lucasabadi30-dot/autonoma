import { z } from 'zod';
import { fontFaceCss } from './fonts.js';
import { pagedPolyfillSource } from './html.js';
import { escapeHtml } from './markdown.js';
import { DEFAULT_THEME, safeColor, type BrandTheme } from './styles.js';

export const CalendarSpec = z.object({
  title: z.string().min(3).max(120),
  subtitle: z.string().max(200).optional(),
  editionLabel: z.string().min(3).max(80),
  disclaimers: z.array(z.string().min(10).max(800)).max(4).default([]),
  /** How to use it, shown before the plan. */
  howTo: z.array(z.string().min(3).max(300)).min(1).max(8),
  /** Day-by-day plan (e.g. 30-day plan, weekly routine). */
  days: z
    .array(
      z.object({
        label: z.string().min(1).max(30), // "Día 1", "Lunes"
        title: z.string().min(1).max(80),
        tasks: z.array(z.string().min(1).max(160)).min(1).max(8),
      }),
    )
    .min(1)
    .max(120),
  /** Optional blank weekly tracker pages with these row labels (habits, meals…). */
  tracker: z
    .object({
      title: z.string().min(1).max(80),
      rows: z.array(z.string().min(1).max(40)).min(1).max(14),
      weeks: z.number().int().min(1).max(8),
    })
    .optional(),
});
export type CalendarSpec = z.infer<typeof CalendarSpec>;

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

export function buildCalendarHtml(
  input: CalendarSpec,
  theme: BrandTheme = DEFAULT_THEME,
): { html: string; days: number } {
  const s = CalendarSpec.parse(input);
  const primary = safeColor(theme.primary, DEFAULT_THEME.primary);
  const accent = safeColor(theme.accent, DEFAULT_THEME.accent);
  const css = `
@page{size:A4;margin:16mm 14mm 18mm;@bottom-center{content:counter(page);font:8pt 'Inter',sans-serif;color:#666;}}
@page cover{margin:0;@bottom-center{content:none;}}
html{font-family:'Inter',sans-serif;font-size:9.5pt;line-height:1.4;color:#1b1b1b;}
body{margin:0;}
.cover{page:cover;break-after:page;height:100%;box-sizing:border-box;padding:22% 12%;background:${primary};color:#fff;display:flex;flex-direction:column;}
.cover .brand{font:700 9pt 'Montserrat',sans-serif;letter-spacing:.12em;text-transform:uppercase;opacity:.85;}
.cover h1{font:800 28pt/1.15 'Montserrat',sans-serif;margin:auto 0 .4em;}
.cover .bar{height:6px;width:30%;background:${accent};}
.cover .edition{margin-top:auto;font-size:8.5pt;opacity:.8;}
h2{font:700 14pt 'Montserrat',sans-serif;color:${primary};margin:0 0 .7em;}
.front{break-after:page;}
.disclaimer{font-size:8.5pt;border-left:3px solid ${accent};padding-left:.8em;margin:0 0 .8em;}
.howto li{margin:.3em 0;}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:5mm;}
.day{border:1px solid #ccc;border-top:4px solid ${primary};border-radius:3px;padding:3mm 4mm;break-inside:avoid;}
.day .label{font:700 8pt 'Montserrat',sans-serif;color:${accent};text-transform:uppercase;letter-spacing:.08em;}
.day h3{font:700 10.5pt 'Montserrat',sans-serif;margin:.1em 0 .4em;}
.day ul{list-style:none;padding:0;margin:0;}
.day li{padding-left:1.4em;position:relative;margin:.25em 0;}
.day li::before{content:'';position:absolute;left:0;top:.2em;width:.8em;height:.8em;border:1.3px solid #333;border-radius:2px;}
.tracker{break-before:page;}
.tracker table{width:100%;border-collapse:collapse;}
.tracker th,.tracker td{border:1px solid #bbb;height:9mm;text-align:center;font-size:8.5pt;}
.tracker th{background:${primary};color:#fff;}
.tracker td.row{text-align:left;padding-left:2mm;width:28%;font-weight:600;}
`;
  const daysHtml = s.days
    .map(
      (d) =>
        `<div class="day"><div class="label">${escapeHtml(d.label)}</div><h3>${escapeHtml(d.title)}</h3><ul>${d.tasks
          .map((t) => `<li>${escapeHtml(t)}</li>`)
          .join('')}</ul></div>`,
    )
    .join('');
  const tracker = s.tracker
    ? Array.from({ length: s.tracker.weeks }, (_, w) => {
        const t = s.tracker!;
        return `<section class="tracker"><h2>${escapeHtml(t.title)} — semana ${w + 1}</h2><table><tr><th></th>${WEEKDAYS.map((d) => `<th>${d}</th>`).join('')}</tr>${t.rows
          .map(
            (r) =>
              `<tr><td class="row">${escapeHtml(r)}</td>${WEEKDAYS.map(() => '<td></td>').join('')}</tr>`,
          )
          .join('')}</table></section>`;
      }).join('')
    : '';
  const html = `<!DOCTYPE html><html lang="es-AR"><head><meta charset="utf-8"><title>${escapeHtml(s.title)}</title>
<style>${fontFaceCss()}</style><style>${css}</style>
<script>window.PagedConfig={auto:true,after:function(flow){window.__pagedTotal=flow.total;window.__pagedDone=true;}};</script>
<script>${pagedPolyfillSource().replace(/<\/script/gi, '<\\/script')}</script></head><body>
<section class="cover"><div class="brand">${escapeHtml(theme.name)}</div><div class="bar"></div><h1>${escapeHtml(s.title)}</h1>${
    s.subtitle ? `<p>${escapeHtml(s.subtitle)}</p>` : ''
  }<p class="edition">${escapeHtml(s.editionLabel)}</p></section>
<section class="front"><h2>Cómo usarlo</h2><ol class="howto">${s.howTo.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ol>${s.disclaimers
    .map((d) => `<p class="disclaimer">${escapeHtml(d)}</p>`)
    .join('')}</section>
<section><h2>Plan</h2><div class="grid">${daysHtml}</div></section>
${tracker}
</body></html>`;
  return { html, days: s.days.length };
}
