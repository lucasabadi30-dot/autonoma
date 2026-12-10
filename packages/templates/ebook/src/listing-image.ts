import type { Browser } from 'playwright';
import { fontFaceCss } from './fonts.js';
import { escapeHtml } from './markdown.js';
import { DEFAULT_THEME, safeColor, type BrandTheme } from './styles.js';

/** Square store/catalog image (Shopify and Meta catalogs prefer 1:1, ≥ 1080 px). */
export const LISTING_IMAGE_PX = 1200;

export interface ListingImageSpec {
  title: string;
  subtitle?: string | undefined;
  /** What is inside, e.g. ["E-book PDF", "Planilla Excel"]. */
  badges: string[];
  theme?: BrandTheme;
}

/**
 * A flat "book cover on a card" mockup, no AI and no network: the cover uses the same colors and
 * fonts as the PDF, so the image shows what the buyer gets.
 */
export function listingImageHtml(spec: ListingImageSpec): string {
  const t = spec.theme ?? DEFAULT_THEME;
  const primary = safeColor(t.primary, DEFAULT_THEME.primary);
  const accent = safeColor(t.accent, DEFAULT_THEME.accent);
  const px = LISTING_IMAGE_PX;
  const badges = spec.badges
    .slice(0, 4)
    .map((b) => `<span class="badge">${escapeHtml(b)}</span>`)
    .join('');
  const len = spec.title.length;
  const titleSize = len > 70 ? 46 : len > 45 ? 54 : 64;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<style>${fontFaceCss()}</style><style>
html,body{margin:0;width:${px}px;height:${px}px;}
body{background:linear-gradient(160deg,#f6f4ef 0%,#e9e4da 100%);display:flex;align-items:center;justify-content:center;font-family:'Inter',sans-serif;}
.wrap{display:flex;flex-direction:column;align-items:center;gap:44px;}
.book{width:640px;height:860px;box-sizing:border-box;background:${primary};color:#fff;border-radius:6px 14px 14px 6px;
  box-shadow:-14px 0 0 rgba(0,0,0,.18) inset, 0 40px 80px rgba(0,0,0,.28), 0 8px 20px rgba(0,0,0,.18);
  padding:96px 64px 64px 76px;display:flex;flex-direction:column;}
.brand{font:700 22px 'Montserrat',sans-serif;letter-spacing:.14em;text-transform:uppercase;opacity:.85;}
.bar{height:10px;width:34%;background:${accent};margin:28px 0 0;}
h1{font:800 ${titleSize}px/1.12 'Montserrat',sans-serif;margin:auto 0 22px;overflow-wrap:anywhere;}
.subtitle{font-size:26px;line-height:1.35;opacity:.92;margin:0;}
.badges{display:flex;gap:14px;flex-wrap:wrap;justify-content:center;max-width:1000px;}
.badge{font:600 26px 'Inter',sans-serif;color:#1d2327;background:#fff;border:2px solid ${accent};border-radius:999px;padding:10px 24px;}
</style></head><body><div class="wrap"><div class="book"><div class="brand">${escapeHtml(t.name)}</div><div class="bar"></div>
<h1>${escapeHtml(spec.title)}</h1>${spec.subtitle ? `<p class="subtitle">${escapeHtml(spec.subtitle)}</p>` : ''}</div>
<div class="badges">${badges}</div></div></body></html>`;
}

/** PNG of listingImageHtml, rendered offline (every request aborted). */
export async function renderListingImage(
  spec: ListingImageSpec,
  browser: Browser,
): Promise<Buffer> {
  const context = await browser.newContext({
    viewport: { width: LISTING_IMAGE_PX, height: LISTING_IMAGE_PX },
    deviceScaleFactor: 1,
    offline: true,
  });
  try {
    const page = await context.newPage();
    await page.route('**/*', (route) => route.abort());
    await page.setContent(listingImageHtml(spec), { waitUntil: 'load', timeout: 30_000 });
    await page.evaluate('document.fonts.ready');
    return await page.screenshot({ type: 'png', fullPage: false });
  } finally {
    await context.close();
  }
}
