import { z } from 'zod';

/** Families available offline (@fontsource, OFL-1.1); the e-book templates embed the same ones. */
export const FONT_FAMILIES = ['Montserrat', 'Lora', 'Inter'] as const;
export type FontFamily = (typeof FONT_FAMILIES)[number];

/** Geometric marks the logo generator draws (§13.2: isotipo geométrico simple). */
export const MARK_SHAPES = [
  'circle',
  'rounded-square',
  'arch',
  'diamond',
  'leaf',
  'stripe',
] as const;
export type MarkShape = (typeof MARK_SHAPES)[number];

const Hex = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'color #rrggbb')
  .transform((s) => s.toLowerCase());
const Phrase = (min: number, max: number) => z.string().trim().min(min).max(max);

export const BrandIdentity = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2)
    .max(24)
    .regex(/^[\p{L}][\p{L}\p{N} ]*$/u, 'letters, digits and spaces'),
  slug: z.string().regex(/^[a-z][a-z0-9-]{1,30}$/),
  tagline: Phrase(5, 80),
  palette: z.strictObject({
    primary: Hex,
    secondary: Hex,
    accent: Hex,
    background: Hex,
    text: Hex,
    success: Hex,
    warning: Hex,
    danger: Hex,
  }),
  fonts: z.strictObject({ heading: z.enum(FONT_FAMILIES), body: z.enum(FONT_FAMILIES) }),
  radius_px: z.number().int().min(0).max(24),
  mark: z.strictObject({
    shape: z.enum(MARK_SHAPES),
    initials: z.string().regex(/^[A-ZÁÉÍÓÚÑ]{1,2}$/u, '1–2 capital letters'),
  }),
  photo_style: Phrase(10, 300),
  voice: z.strictObject({
    adjectives: z.array(Phrase(3, 30)).length(3),
    forbidden_words: z.array(Phrase(2, 40)).min(3).max(30),
    sample: Phrase(20, 400),
  }),
  do: z.array(Phrase(5, 160)).min(2).max(8),
  dont: z.array(Phrase(5, 160)).min(2).max(8),
});
export type BrandIdentity = z.infer<typeof BrandIdentity>;

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.x relative luminance of a #rrggbb color. */
export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

/** WCAG 2.x contrast ratio (1–21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Legibility rules the palette must meet (WCAG AA): body text 4.5:1 on the background, button
 * labels 4.5:1 on the primary, logo and accent 3:1 on the background. Returns human-readable
 * problems (empty = ok).
 */
export function paletteIssues(p: BrandIdentity['palette']): string[] {
  const rules: [string, string, string, number][] = [
    ['text', p.text, p.background, 4.5],
    ['background on primary (buttons)', p.background, p.primary, 4.5],
    ['primary', p.primary, p.background, 3],
    ['accent', p.accent, p.background, 3],
  ];
  return rules
    .map(([what, fg, bg, min]) => [what, contrast(fg, bg), min] as const)
    .filter(([, ratio, min]) => ratio < min)
    .map(([what, ratio, min]) => `${what}: contrast ${ratio.toFixed(2)}:1 < ${min}:1`);
}
