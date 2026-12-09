import type { BrandIdentity } from './identity.js';
import { contrast } from './identity.js';
import { escapeXml as esc, logoSvg, markSvg } from './logo.js';

/** One-page brand guide (standalone HTML, no scripts, no external requests). */
export function brandGuideHtml(id: BrandIdentity, houseDomain: string | null): string {
  const p = id.palette;
  const swatch = (name: string, hex: string) =>
    `<figure><div class="sw" style="background:${hex}"></div><figcaption><b>${esc(name)}</b><br>${hex}<br>${contrast(hex, p.background).toFixed(1)}:1 sobre fondo</figcaption></figure>`;
  const list = (xs: string[]) => `<ul>${xs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  const light = logoSvg(id, 'light').svg;
  const dark = logoSvg(id, 'dark').svg;
  return `<!doctype html>
<html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(id.name)} — guía de marca</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;color:${p.text};background:${p.background};line-height:1.5}
main{max-width:860px;margin:0 auto;padding:32px 20px}
h1,h2{color:${p.primary}} h2{margin-top:40px;border-bottom:2px solid ${p.accent};padding-bottom:4px}
.logos{display:grid;grid-template-columns:1fr 1fr;gap:16px}.logos div{padding:24px;border-radius:${id.radius_px}px}
.logos svg{width:100%;height:80px}.mark svg{width:96px;height:96px}
.pal{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.sw{height:64px;border-radius:${id.radius_px}px;border:1px solid #0002}
figure{margin:0;font-size:13px} table{border-collapse:collapse} td{padding:4px 12px 4px 0;vertical-align:top}
</style></head><body><main>
<h1>${esc(id.name)}</h1><p>${esc(id.tagline)}</p>
<h2>Logo</h2>
<div class="logos"><div style="background:${p.background};border:1px solid #0002">${light}</div><div style="background:${p.text}">${dark}</div></div>
<p class="mark">${markSvg(id)}</p>
<p>Usá los archivos del kit; no redibujes ni deformes el logo. Margen libre alrededor: la mitad del alto del isotipo.</p>
<h2>Colores</h2>
<div class="pal">${Object.entries(p)
    .map(([k, v]) => swatch(k, v))
    .join('')}</div>
<h2>Tipografías (Google Fonts, licencia OFL)</h2>
<table><tr><td>Títulos</td><td><b>${esc(id.fonts.heading)}</b> 700</td></tr><tr><td>Texto</td><td><b>${esc(id.fonts.body)}</b> 400</td></tr><tr><td>Radio de bordes</td><td>${id.radius_px}px</td></tr></table>
<h2>Voz</h2>
<p><b>${id.voice.adjectives.map(esc).join(' · ')}</b></p>
<p>Ejemplo: “${esc(id.voice.sample)}”</p>
<p>Palabras prohibidas: ${id.voice.forbidden_words.map(esc).join(', ')}</p>
<h2>Fotografía</h2><p>${esc(id.photo_style)}</p>
<h2>Sí</h2>${list(id.do)}<h2>No</h2>${list(id.dont)}
<h2>Dominio</h2><p>${houseDomain ? `${esc(id.slug)}.${esc(houseDomain)}` : `${esc(id.slug)}.&lt;dominio de la casa&gt; (pendiente)`}</p>
<p><small>Kit generado por AUTÓNOMA. Sin testimonios ni credenciales inventadas en ninguna pieza.</small></p>
</main></body></html>
`;
}
