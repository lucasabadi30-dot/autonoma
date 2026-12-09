import { describe, expect, it } from 'vitest';
import { buildCalendarHtml, buildEbookHtml, countWords, type EbookDoc } from './index.js';

const S1 = '0190a3c4-1111-7000-8000-000000000001';
const S2 = '0190a3c4-1111-7000-8000-000000000002';

const doc = (markdown: string): EbookDoc => ({
  kind: 'ebook',
  title: 'Menú semanal económico',
  editionLabel: 'Edición diciembre 2026',
  disclaimers: ['Este material es informativo y no reemplaza a un profesional.'],
  chapters: [{ title: 'Planificar', sections: [{ title: 'Base', markdown }] }],
  sources: [
    { id: S1, title: 'Guía alimentaria', url: 'https://example.org/guia' },
    { id: S2, title: 'Precios', url: 'https://example.org/precios' },
  ],
});

describe('buildEbookHtml', () => {
  it('escapes raw HTML and drops non-http links from LLM Markdown', () => {
    const b = buildEbookHtml(
      doc(
        'Hola <script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1)) [ok](https://example.org)',
      ),
      { style: 'clasico', withPolyfill: false },
    );
    expect(b.html).not.toMatch(/<script>alert/);
    expect(b.html).not.toMatch(/<img /);
    expect(b.html).not.toMatch(/javascript:/);
    expect(b.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(b.html).toContain('<a href="https://example.org">ok</a>');
  });

  it('numbers citations in first-use order and lists only cited sources', () => {
    const b = buildEbookHtml(
      doc(`Dato B [[SRC:${S2}]]. Dato A [[SRC:${S1}]]. Otra vez B [[SRC:${S2}]].`),
      {
        style: 'moderno',
        withPolyfill: false,
      },
    );
    expect(b.citedSourceIds).toEqual([S2, S1]);
    expect(b.html).toContain('<li id="src-1">Precios.');
    expect(b.html).toContain('<li id="src-2">Guía alimentaria.');
  });

  it('reports unknown citations and unresolved [[CHECK]] markers', () => {
    const b = buildEbookHtml(
      doc(
        'Dato [[CHECK]] y otro [[CHECK: precio]] con fuente [[SRC:0190a3c4-1111-7000-8000-00000000dead]].',
      ),
      { style: 'clasico', withPolyfill: false },
    );
    expect(b.unresolvedChecks).toBe(2);
    expect(b.unknownCitations).toEqual(['0190a3c4-1111-7000-8000-00000000dead']);
    expect(b.html).not.toContain('[[CHECK');
  });

  it('rejects unknown styles and invalid docs', () => {
    expect(() => buildEbookHtml(doc('x'), { style: 'otro' as never })).toThrow();
    expect(() => buildEbookHtml({ ...doc('x'), chapters: [] }, { style: 'clasico' })).toThrow();
  });

  it('counts words without markers or Markdown symbols', () => {
    expect(countWords(`## Título\n\n- uno dos [[SRC:${S1}]] [[CHECK]]`)).toBe(3);
  });
});

describe('buildCalendarHtml', () => {
  it('escapes user text and renders one box per day', () => {
    const { html, days } = buildCalendarHtml({
      title: 'Plan de 7 días',
      editionLabel: 'Edición diciembre 2026',
      howTo: ['Imprimilo'],
      days: Array.from({ length: 7 }, (_, i) => ({
        label: `Día ${i + 1}`,
        title: '<b>x</b>',
        tasks: ['Tarea'],
      })),
    });
    expect(days).toBe(7);
    expect(html.match(/class="day"/g)).toHaveLength(7);
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});
