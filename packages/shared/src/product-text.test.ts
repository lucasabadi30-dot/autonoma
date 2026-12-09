import { describe, expect, it } from 'vitest';
import {
  citedSourceIds,
  countCheckMarkers,
  countWords,
  longQuotes,
  ngramOverlap,
} from './product-text.js';

const A = '0190a3c4-1111-7000-8000-00000000000a';

describe('product text rules', () => {
  it('counts words, markers and citations', () => {
    const md = `## Título\n\nUno dos [[SRC:${A}]] tres [[CHECK]] [[CHECK: dato]] [[SRC:${A.toUpperCase()}]]`;
    expect(countWords(md)).toBe(4);
    expect(countCheckMarkers(md)).toBe(2);
    expect(citedSourceIds(md)).toEqual([A]);
  });

  it('flags quotes over 25 words only', () => {
    const long = Array.from({ length: 26 }, (_, i) => `p${i}`).join(' ');
    expect(longQuotes(`Dijo “${long}”.`)).toHaveLength(1);
    expect(longQuotes('Dijo "corto y al pie".')).toEqual([]);
  });

  it('measures 5-gram overlap with references', () => {
    const ref = 'las verduras de estación cuestan menos en las ferias';
    expect(ngramOverlap(ref, [ref]).ratio).toBe(1);
    expect(
      ngramOverlap('texto completamente distinto sin nada en común con eso', [ref]).ratio,
    ).toBe(0);
    const pad = Array.from({ length: 200 }, (_, i) => `w${i}`).join(' ');
    const o = ngramOverlap(`${pad} ${ref} ${pad.replaceAll('w', 'z')}`, [ref]);
    expect(o.longestRun).toBe(9);
    expect(o.ratio).toBeLessThan(0.02);
  });
});
