export { ngramOverlap, repetitionRatio, shingles, tokens, type Overlap } from '@autonoma/shared';

export const normalizeSpaces = (s: string): string => s.replace(/\s+/g, ' ').trim();
