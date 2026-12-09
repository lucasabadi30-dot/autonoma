import { textShape } from './fonts.js';
import type { BrandIdentity, MarkShape } from './identity.js';

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Shape of the mark in a 100×100 box. */
function shapeSvg(shape: MarkShape, fill: string, accent: string): string {
  switch (shape) {
    case 'circle':
      return `<circle cx="50" cy="50" r="48" fill="${fill}"/>`;
    case 'rounded-square':
      return `<rect x="2" y="2" width="96" height="96" rx="22" fill="${fill}"/>`;
    case 'arch':
      return `<path d="M2 98V50A48 48 0 0 1 98 50V98Z" fill="${fill}"/>`;
    case 'diamond':
      return `<path d="M50 1L99 50L50 99L1 50Z" fill="${fill}"/>`;
    case 'leaf':
      return `<path d="M2 98V50A48 48 0 0 1 50 2H98V50A48 48 0 0 1 50 98Z" fill="${fill}"/>`;
    case 'stripe':
      return `<rect x="2" y="2" width="96" height="96" rx="12" fill="${fill}"/><rect x="2" y="80" width="96" height="18" rx="0" fill="${accent}"/>`;
  }
}

/** Box the initials must fit in, per shape (diamond and arch leave less room). */
const ROOM: Record<MarkShape, { w: number; h: number; cy: number }> = {
  circle: { w: 56, h: 42, cy: 50 },
  'rounded-square': { w: 60, h: 46, cy: 50 },
  arch: { w: 56, h: 40, cy: 60 },
  diamond: { w: 44, h: 32, cy: 50 },
  leaf: { w: 56, h: 42, cy: 50 },
  stripe: { w: 60, h: 40, cy: 42 },
};

/** The isotipo: geometric shape with the initials cut in the background color (viewBox 100). */
export function markSvgBody(id: BrandIdentity): string {
  const { primary, accent, background } = id.palette;
  const room = ROOM[id.mark.shape];
  const t = textShape(id.mark.initials, id.fonts.heading, 700, 100);
  const scale = Math.min(room.w / (t.x2 - t.x1), room.h / (t.y2 - t.y1));
  const tx = 50 - ((t.x1 + t.x2) / 2) * scale;
  const ty = room.cy - ((t.y1 + t.y2) / 2) * scale;
  return `${shapeSvg(id.mark.shape, primary, accent)}<path transform="translate(${r2(tx)} ${r2(ty)}) scale(${r2(scale)})" d="${t.d}" fill="${background}"/>`;
}

export function markSvg(id: BrandIdentity): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="${escapeXml(id.name)}">${markSvgBody(id)}</svg>`;
}

export function escapeXml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!,
  );
}

export interface Lockup {
  svg: string;
  width: number;
  height: number;
}

/**
 * Horizontal logo: mark + wordmark. `light` is for light backgrounds (wordmark in the text
 * color); `dark` for dark ones (wordmark in the background color).
 */
export function logoSvg(id: BrandIdentity, variant: 'light' | 'dark'): Lockup {
  const word = textShape(id.name, id.fonts.heading, 700, 64);
  const wordH = word.y2 - word.y1;
  const gap = 28;
  const width = 100 + gap + (word.x2 - word.x1);
  const height = 100;
  const tx = 100 + gap - word.x1;
  const ty = 50 - (word.y1 + wordH / 2);
  const color = variant === 'light' ? id.palette.text : id.palette.background;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(width)} ${height}" role="img" aria-label="${escapeXml(id.name)}"><g>${markSvgBody(id)}</g><path transform="translate(${r2(tx)} ${r2(ty)})" d="${word.d}" fill="${color}"/></svg>`;
  return { svg, width: r2(width), height };
}

/** Wide banner (logo + tagline on the primary color). Facebook crops covers: keep it centered. */
export function bannerSvg(id: BrandIdentity, width: number, height: number): string {
  const { primary, background } = id.palette;
  const word = textShape(id.name, id.fonts.heading, 700, 100);
  const tag = textShape(id.tagline, id.fonts.body, 400, 100);
  const maxW = width * 0.6;
  const s1 = Math.min(maxW / (word.x2 - word.x1), (height * 0.18) / (word.y2 - word.y1));
  const s2 = Math.min(maxW / (tag.x2 - tag.x1), (height * 0.07) / (tag.y2 - tag.y1));
  const markSize = height * 0.22;
  const cx = width / 2;
  const markY = height * 0.2;
  const wordY = markY + markSize + height * 0.08 - word.y1 * s1;
  const tagY = wordY + word.y2 * s1 + height * 0.06 - tag.y1 * s2;
  const darkId = { ...id, palette: { ...id.palette, primary: background, background: primary } };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${primary}"/><g transform="translate(${r2(cx - markSize / 2)} ${r2(markY)}) scale(${r2(markSize / 100)})">${markSvgBody(darkId)}</g><path transform="translate(${r2(cx - ((word.x1 + word.x2) / 2) * s1)} ${r2(wordY)}) scale(${r2(s1)})" d="${word.d}" fill="${background}"/><path transform="translate(${r2(cx - ((tag.x1 + tag.x2) / 2) * s2)} ${r2(tagY)}) scale(${r2(s2)})" d="${tag.d}" fill="${background}" fill-opacity="0.9"/></svg>`;
}

/** Square image: the mark centered on the background (profile pictures, app icons). */
export function squareSvg(id: BrandIdentity, padding = 0.18): string {
  const inner = 100 * (1 - padding * 2);
  const off = 100 * padding;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${id.palette.background}"/><g transform="translate(${off} ${off}) scale(${r2(inner / 100)})">${markSvgBody(id)}</g></svg>`;
}
