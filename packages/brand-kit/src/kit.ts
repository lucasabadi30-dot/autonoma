import { strToU8, zipSync } from 'fflate';
import { brandGuideHtml } from './guide.js';
import type { BrandIdentity } from './identity.js';
import { bannerSvg, logoSvg, markSvg, squareSvg } from './logo.js';
import { svgToPng } from './png.js';

export interface BrandKit {
  /** File name → bytes (svg, png, html, json, txt). */
  files: Map<string, Uint8Array>;
  /** All files in one ZIP (what the panel offers for download). */
  zip: Uint8Array;
}

/**
 * Banner size for social covers. Not verified against Meta's current help page (the session
 * could not read it): 16:9 at 1920×1080 with the content centered, so crops keep the logo.
 */
export const COVER = { width: 1920, height: 1080 } as const;

export function buildBrandKit(id: BrandIdentity, houseDomain: string | null): BrandKit {
  const files = new Map<string, Uint8Array>();
  const svg = (name: string, s: string) => files.set(name, strToU8(s));
  const light = logoSvg(id, 'light');
  const dark = logoSvg(id, 'dark');
  const mark = markSvg(id);
  const square = squareSvg(id);
  const banner = bannerSvg(id, COVER.width, COVER.height);
  svg('logo/logo-claro.svg', light.svg);
  svg('logo/logo-oscuro.svg', dark.svg);
  svg('logo/isotipo.svg', mark);
  svg('web/favicon.svg', mark);
  files.set('logo/logo-claro-1200.png', svgToPng(light.svg, 1200));
  files.set('logo/logo-oscuro-1200.png', svgToPng(dark.svg, 1200, id.palette.text));
  files.set('logo/isotipo-512.png', svgToPng(mark, 512));
  files.set('web/favicon-32.png', svgToPng(mark, 32));
  files.set('web/apple-touch-icon-180.png', svgToPng(square, 180));
  files.set('redes/perfil-1080.png', svgToPng(square, 1080));
  files.set('redes/portada-1920x1080.png', svgToPng(banner, COVER.width));
  files.set('guia-de-marca.html', strToU8(brandGuideHtml(id, houseDomain)));
  files.set('identidad.json', strToU8(`${JSON.stringify(id, null, 2)}\n`));
  files.set(
    'LEEME.txt',
    strToU8(
      [
        `Kit de marca: ${id.name}`,
        '',
        'logo/   logo horizontal para fondo claro y oscuro (SVG y PNG) e isotipo.',
        'web/    favicon e ícono para el sitio.',
        'redes/  foto de perfil (cuadrada) y portada (1920×1080, el contenido va centrado',
        '        porque Facebook recorta la portada según el dispositivo).',
        'guia-de-marca.html  colores, tipografías, voz y reglas de uso.',
        'identidad.json      la identidad en datos (la usa el sistema).',
        '',
      ].join('\n'),
    ),
  );
  const zip = zipSync(Object.fromEntries([...files].map(([k, v]) => [`${id.slug}/${k}`, v])), {
    level: 6,
    mtime: new Date('2026-01-01T00:00:00Z'),
  });
  return { files, zip };
}
