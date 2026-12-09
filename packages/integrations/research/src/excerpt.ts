/** §23 Etapa 3: source excerpts are short quotes, never full text. */
export const MAX_EXCERPT_WORDS = 25;

export function wordCount(s: string): number {
  return s.trim().split(/\s+/u).filter(Boolean).length;
}
