/** Word tokens for overlap checks: lowercase, accents kept, punctuation dropped. */
export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFC')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0);
}

export function shingles(words: string[], n = 5): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(' '));
  return out;
}

export interface Overlap {
  /** Shared 5-grams / 5-grams of the product text (0–1). */
  ratio: number;
  shared: number;
  total: number;
  examples: string[];
}

/** §12.3: share of the product's 5-grams that appear in any reference text (source excerpts). */
export function ngramOverlap(text: string, references: string[], n = 5): Overlap {
  const mine = shingles(tokens(text), n);
  const refs = new Set<string>();
  for (const r of references) for (const s of shingles(tokens(r), n)) refs.add(s);
  const examples: string[] = [];
  let shared = 0;
  for (const s of mine) {
    if (refs.has(s)) {
      shared++;
      if (examples.length < 5) examples.push(s);
    }
  }
  return { ratio: mine.size ? shared / mine.size : 0, shared, total: mine.size, examples };
}

/** Self-repetition: share of 5-grams that occur more than once (filler/copy-paste signal). */
export function repetitionRatio(text: string, n = 8): number {
  const w = tokens(text);
  const seen = new Map<string, number>();
  for (let i = 0; i + n <= w.length; i++) {
    const k = w.slice(i, i + n).join(' ');
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  if (!seen.size) return 0;
  let repeated = 0;
  for (const c of seen.values()) if (c > 1) repeated += c;
  return repeated / Math.max(1, w.length - n + 1);
}

export const normalizeSpaces = (s: string): string => s.replace(/\s+/g, ' ').trim();
