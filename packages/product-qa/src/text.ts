export { ngramOverlap, repetitionRatio, shingles, tokens, type Overlap } from '@autonoma/shared';

/** Compare PDF text with source text: ligatures (ﬁ → fi) and soft hyphens out, spaces collapsed. */
export const normalizeSpaces = (s: string): string =>
  s
    .normalize('NFKC')
    .replace(/\u00ad/g, '')
    .replace(/\s+/g, ' ')
    .trim();
