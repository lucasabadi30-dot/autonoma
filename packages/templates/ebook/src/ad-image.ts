import type { Browser } from 'playwright';
import { fontFaceCss } from './fonts.js';
import { escapeHtml } from './markdown.js';
import { DEFAULT_THEME, safeColor, type BrandTheme } from './styles.js';

export type AdLayout = 'promise' | 'contents' | 'audience';
export type AdFormat = 'square' | 'story';
export const AD_SIZES: Record<AdFormat, { w: number; h: number }> = {
  square: { w: 1080, h: 1080 },
  story: { w: 1080, h: 1920 },
};

export interface AdImageSpec {
  layout: AdLayout;
  format: AdFormat;
  /** Big line on the image (≤ 70 chars). */
  hook: string;
  title: string;
  bullets: string[];
  theme?: BrandTheme;
}

/** Static ad (HTML→PNG): a cover mockup plus one message; no faces, no testimonials, no claims. */
export function adImageHtml(s: AdImageSpec): string {
  const t = s.theme ?? DEFAULT_THEME;
  const primary = safeColor(t.primary, DEFAULT_THEME.primary);
  const accent = safeColor(t.accent, DEFAULT_THEME.accent);
  const { w, h } = AD_SIZES[s.format];
  const story = s.format === 'story';
  const bookW = story ? 520 : 380;
  const bookH = Math.round(bookW * 1.34);
  const bullets = s.bullets
    .slice(0, 3)
    .map((b) => `<li>${escapeHtml(b)}</li>`)
    .join('');
  const hookSize = s.hook.length > 50 ? (story ? 64 : 52) : story ? 76 : 62;
  const book = `<div class="book"><div class="brand">${escapeHtml(t.name)}</div><div class="bar"></div><div class="bt">${escapeHtml(s.title)}</div></div>`;
  const text = `<div class="text"><h1>${escapeHtml(s.hook)}</h1>${bullets ? `<ul>${bullets}</ul>` : ''}</div>`;
  const dark = s.layout === 'promise';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>${fontFaceCss()}</style><style>
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden;}
body{font-family:'Inter',sans-serif;background:${dark ? primary : '#f6f4ef'};color:${dark ? '#fff' : '#1d2327'};
  display:flex;${story ? 'flex-direction:column;justify-content:center;gap:70px;padding:120px 80px' : 'align-items:center;gap:56px;padding:0 70px'};box-sizing:border-box;}
.book{flex:none;width:${bookW}px;height:${bookH}px;box-sizing:border-box;background:${dark ? '#fff' : primary};color:${dark ? primary : '#fff'};
  border-radius:4px 12px 12px 4px;padding:${Math.round(bookW * 0.14)}px ${Math.round(bookW * 0.1)}px;display:flex;flex-direction:column;
  box-shadow:-10px 0 0 rgba(0,0,0,.16) inset,0 30px 60px rgba(0,0,0,.3);${story ? 'align-self:center;' : ''}}
.brand{font:700 ${Math.round(bookW / 24)}px 'Montserrat',sans-serif;letter-spacing:.14em;text-transform:uppercase;opacity:.85;}
.bar{height:8px;width:34%;background:${accent};margin-top:18px;}
.bt{font:800 ${Math.round(bookW / (s.title.length > 45 ? 13 : 10.5))}px/1.12 'Montserrat',sans-serif;margin-top:auto;overflow-wrap:anywhere;}
h1{font:800 ${hookSize}px/1.1 'Montserrat',sans-serif;margin:0 0 28px;}
ul{margin:0;padding:0;list-style:none;font-size:${story ? 40 : 32}px;line-height:1.35;}
li{margin:0 0 14px;padding-left:44px;position:relative;}
li::before{content:'';position:absolute;left:0;top:.42em;width:22px;height:22px;border-radius:50%;background:${accent};}
</style></head><body>${s.layout === 'contents' && !story ? text + book : book + text}</body></html>`;
}

export async function renderAdImage(spec: AdImageSpec, browser: Browser): Promise<Buffer> {
  const { w, h } = AD_SIZES[spec.format];
  const context = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: 1,
    offline: true,
  });
  try {
    const page = await context.newPage();
    await page.route('**/*', (route) => route.abort());
    await page.setContent(adImageHtml(spec), { waitUntil: 'load', timeout: 30_000 });
    await page.evaluate('document.fonts.ready');
    return await page.screenshot({ type: 'png' });
  } finally {
    await context.close();
  }
}
