// Text rules shared by the product writer tools (ops-api), the renderer and QA (§12.2–12.3).

/** Marker the content-writer leaves on factual claims; the fact-checker must resolve all. */
export const CHECK_MARKER = /\[\[CHECK(?::[^\]]*)?\]\]/g;
/** Citation marker: [[SRC:<source uuid>]]. */
export const SOURCE_MARKER = /\[\[SRC:([0-9a-f-]{36})\]\]/gi;
/** §12.3: quoted text from a source may not exceed this many words. */
export const MAX_QUOTE_WORDS = 25;

export function countWords(md: string): number {
  const plain = md
    .replace(SOURCE_MARKER, ' ')
    .replace(CHECK_MARKER, ' ')
    .replace(/[#>*_`|[\]()-]/g, ' ');
  return plain.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export const countCheckMarkers = (md: string): number => (md.match(CHECK_MARKER) ?? []).length;

export function citedSourceIds(md: string): string[] {
  return [...new Set([...md.matchAll(SOURCE_MARKER)].map((m) => m[1]!.toLowerCase()))];
}

/** Quoted passages (“…”, "…", «…») longer than the limit. */
export function longQuotes(md: string, maxWords = MAX_QUOTE_WORDS): string[] {
  const out: string[] = [];
  for (const m of md.matchAll(/[“"«]([^”"»\n]{3,})[”"»]/g)) {
    if (countWords(m[1]!) > maxWords) out.push(m[1]!.slice(0, 80));
  }
  return out;
}

/** Word tokens for overlap checks: lowercase, punctuation dropped. */
export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(SOURCE_MARKER, ' ')
    .replace(CHECK_MARKER, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 0);
}

export function shingles(words: string[], n = 5): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(' '));
  return out;
}

export interface Overlap {
  /** Shared n-grams / n-grams of the text (0–1). */
  ratio: number;
  shared: number;
  total: number;
  examples: string[];
  /** Longest run of consecutive words copied from one reference (0 if none). */
  longestRun: number;
}

/** Unquoted text copied verbatim from a source may not run this long (§12.3). */
export const MAX_COPIED_RUN_WORDS = 12;

/** §12.3: share of the text's 5-grams found in any reference (source excerpts). */
export function ngramOverlap(text: string, references: readonly string[], n = 5): Overlap {
  const words = tokens(text);
  const mine = shingles(words, n);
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
  // Consecutive shared n-grams form one copied run of (streak + n - 1) words.
  let longestRun = 0;
  let streak = 0;
  for (let i = 0; i + n <= words.length; i++) {
    streak = refs.has(words.slice(i, i + n).join(' ')) ? streak + 1 : 0;
    if (streak) longestRun = Math.max(longestRun, streak + n - 1);
  }
  return {
    ratio: mine.size ? shared / mine.size : 0,
    shared,
    total: mine.size,
    examples,
    longestRun,
  };
}

/** Share of n-grams that repeat inside the text (filler / copy-paste signal). */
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
