import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import opentype, { type Font, type Glyph, type PathCommand } from 'opentype.js';
import type { FontFamily } from './identity.js';

const require = createRequire(import.meta.url);

const FILES: Record<FontFamily, Record<400 | 700, string>> = {
  Montserrat: {
    400: '@fontsource/montserrat/files/montserrat-latin-400-normal.woff',
    700: '@fontsource/montserrat/files/montserrat-latin-700-normal.woff',
  },
  Lora: {
    400: '@fontsource/lora/files/lora-latin-400-normal.woff',
    700: '@fontsource/lora/files/lora-latin-700-normal.woff',
  },
  Inter: {
    400: '@fontsource/inter/files/inter-latin-400-normal.woff',
    700: '@fontsource/inter/files/inter-latin-700-normal.woff',
  },
};

const cache = new Map<string, Font>();

/** OFL fonts from @fontsource (WOFF: opentype.js does not read WOFF2). */
export function loadFont(family: FontFamily, weight: 400 | 700): Font {
  const file = FILES[family][weight];
  let font = cache.get(file);
  if (!font) {
    const buf = readFileSync(require.resolve(file));
    font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    cache.set(file, font);
  }
  return font;
}

export interface TextShape {
  /** SVG path data with the baseline at y = 0 and the pen starting at x = 0. */
  d: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const n2 = (v: number | undefined) => {
  if (v === undefined || !Number.isFinite(v)) throw new Error('bad glyph outline');
  return String(Math.round(v * 100) / 100);
};

function shifted(cmds: PathCommand[], dx: number): string {
  return cmds
    .map((c) => {
      switch (c.type) {
        case 'M':
        case 'L':
          return `${c.type}${n2(c.x! + dx)} ${n2(c.y)}`;
        case 'Q':
          return `Q${n2(c.x1! + dx)} ${n2(c.y1)} ${n2(c.x! + dx)} ${n2(c.y)}`;
        case 'C':
          return `C${n2(c.x1! + dx)} ${n2(c.y1)} ${n2(c.x2! + dx)} ${n2(c.y2)} ${n2(c.x! + dx)} ${n2(c.y)}`;
        case 'Z':
          return 'Z';
      }
    })
    .join('');
}

/**
 * Text as outlines, so SVG/PNG render the same everywhere without the font installed. Glyphs
 * are laid out one by one with kerning but without GSUB (opentype.js 2.0 throws on some
 * contextual substitution tables, e.g. Inter and Lora): no ligatures, which a logo can do without.
 */
export function textShape(
  text: string,
  family: FontFamily,
  weight: 400 | 700,
  size: number,
): TextShape {
  const font = loadFont(family, weight);
  const k = size / font.unitsPerEm;
  let x = 0;
  let prev: Glyph | null = null;
  const parts: string[] = [];
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ch of text) {
    const g = font.charToGlyph(ch);
    if (prev) {
      const kern = font.getKerningValue(prev, g);
      if (Number.isFinite(kern)) x += kern * k; // some fonts return undefined for GPOS pairs
    }
    // Outline at the origin, shifted here: opentype.js 2.0 can emit NaN control points for
    // some glyphs when drawn at a fractional x offset (seen with Lora and Inter).
    const path = g.getPath(0, 0, size);
    const d = shifted(path.commands, x);
    if (d) {
      parts.push(d);
      const b = path.getBoundingBox();
      [x1, y1, x2, y2] = [
        Math.min(x1, b.x1 + x),
        Math.min(y1, b.y1),
        Math.max(x2, b.x2 + x),
        Math.max(y2, b.y2),
      ];
    }
    x += (g.advanceWidth ?? 0) * k;
    prev = g;
  }
  if (!parts.length) throw new Error(`no glyphs for "${text}"`);
  return { d: parts.join(''), x1, y1, x2, y2 };
}
