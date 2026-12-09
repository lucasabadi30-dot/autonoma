import { PDFDocument, StandardFonts } from 'pdf-lib';
import { chromium } from 'playwright';
import { buildEbookHtml, printPdf, type EbookDoc } from '@autonoma/template-ebook';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  checkContent,
  checkPdf,
  checkToc,
  inspectPdf,
  ngramOverlap,
  passes,
  type PdfInspection,
} from './index.js';

const T = {
  min_useful_pages: 40,
  useful_page_min_chars: 400,
  max_similarity_ratio: 0.02,
  max_repetition_ratio: 0.06,
};
const DISCLAIMER =
  'Este material es informativo y no reemplaza la consulta con un profesional de la nutrición.';

const hasBrowser = await (async () => {
  try {
    const b = await chromium.launch();
    await b.close();
    return true;
  } catch {
    return false;
  }
})();
// CI must run the render tests (browser installed there); locally they skip without Chromium.
const runRender = hasBrowser || process.env.CI === 'true';

const varied = (i: number, j: number): string =>
  Array.from(
    { length: 7 },
    (_, k) =>
      `Paso ${k + 1} de la sección ${j + 1} del capítulo ${i + 1}: anotá qué comprás el día ${k + 3}, cuánto gastás en verdura número ${i * 31 + j * 7 + k} y qué porción congelás para la semana ${(i + k) % 5}. Revisá la lista ${k * 13 + i} antes de salir y compará el precio ${j * 100 + k * 17} con la feria del barrio ${i + j + k}.`,
  ).join('\n\n');

const doc: EbookDoc = {
  kind: 'ebook',
  title: 'Menú semanal económico',
  editionLabel: 'Edición diciembre 2026',
  disclaimers: [DISCLAIMER],
  chapters: Array.from({ length: 6 }, (_, i) => ({
    title: `Capítulo ${i + 1}: planificar la semana ${i + 1}`,
    sections: Array.from({ length: 3 }, (_, j) => ({
      title: `Parte ${j + 1}`,
      markdown: varied(i, j),
    })),
  })),
  sources: [],
};

describe.skipIf(!runRender)('rendered ebook passes deterministic QA', () => {
  let pdf: PdfInspection;
  beforeAll(async () => {
    const built = buildEbookHtml(doc, { style: 'clasico' });
    const r = await printPdf(built.html);
    pdf = await inspectPdf(r.pdf);
    expect(pdf.pages).toBe(r.pages);
  }, 120_000);

  it('fonts embedded, no blank pages, TOC matches, disclaimer present', () => {
    const checks = checkPdf(
      pdf,
      {
        chapterTitles: doc.chapters.map((c) => c.title),
        minUsefulPages: 10,
        requiredDisclaimers: [DISCLAIMER],
      },
      T,
    );
    expect(checks.filter((c) => !c.ok)).toEqual([]);
    expect(passes(checks)).toBe(true);
  });

  it('flags a TOC that points to the wrong page and a missing disclaimer', () => {
    const shifted = { ...pdf, pageTexts: ['', ...pdf.pageTexts] };
    expect(
      checkToc(
        shifted,
        doc.chapters.map((c) => c.title),
      ).ok,
    ).toBe(false);
    const checks = checkPdf(
      pdf,
      { chapterTitles: [], minUsefulPages: 500, requiredDisclaimers: ['Otro descargo distinto'] },
      T,
    );
    expect(checks.find((c) => c.id === 'useful_pages')!.ok).toBe(false);
    expect(checks.find((c) => c.id === 'disclaimers_present')!.ok).toBe(false);
  });
});

describe('PDF checks on a hand-made PDF', () => {
  it('detects non-embedded fonts and blank pages', async () => {
    const d = await PDFDocument.create();
    const font = await d.embedFont(StandardFonts.Helvetica); // standard 14: not embedded
    d.addPage().drawText('Hola', { font, x: 50, y: 700 });
    d.addPage(); // blank
    const pdf = await inspectPdf(await d.save());
    expect(pdf.blankPages).toEqual([2]);
    const checks = checkPdf(
      pdf,
      { chapterTitles: [], minUsefulPages: 0, requiredDisclaimers: [] },
      T,
    );
    expect(checks.find((c) => c.id === 'fonts_embedded')!.ok).toBe(false);
    expect(checks.find((c) => c.id === 'no_blank_pages')!.ok).toBe(false);
  });
});

describe('content checks', () => {
  const excerpt = 'las verduras de estación cuestan menos en las ferias barriales de la ciudad';
  it('flags copied text above 2% and passes original text', () => {
    const copied = `${excerpt}. Nada más.`;
    expect(ngramOverlap(copied, [excerpt]).ratio).toBeGreaterThan(0.5);
    const original = varied(0, 0) + varied(1, 1);
    const checks = checkContent(
      { text: original, sourceExcerpts: [excerpt], unresolvedChecks: 0, unknownCitations: [] },
      T,
    );
    expect(checks.find((c) => c.id === 'similarity')!.ok).toBe(true);
    const bad = checkContent(
      { text: copied, sourceExcerpts: [excerpt], unresolvedChecks: 1, unknownCitations: ['x'] },
      T,
    );
    expect(bad.filter((c) => !c.ok).map((c) => c.id)).toEqual([
      'similarity',
      'checks_resolved',
      'citations_known',
    ]);
    expect(passes(bad)).toBe(false);
  });

  it('blocks invented testimonials and sales figures', () => {
    const text = `${varied(0, 0)} Más de 10.000 personas ya usan esta planilla. "Me cambió la vida" — Laura, de Salta.`;
    const checks = checkContent(
      { text, sourceExcerpts: [], unresolvedChecks: 0, unknownCitations: [] },
      T,
    );
    const claims = checks.find((c) => c.id === 'no_fabricated_claims')!;
    expect(claims.ok).toBe(false);
    expect(claims.detail).toMatch(/testimonio.*cifras de ventas/);
    expect(passes(checks)).toBe(false);
  });

  it('treats repetition as a warning, not a block', () => {
    const filler =
      'esto es relleno repetido para ocupar espacio en la página sin aportar nada '.repeat(30);
    const checks = checkContent(
      { text: filler, sourceExcerpts: [], unresolvedChecks: 0, unknownCitations: [] },
      T,
    );
    const rep = checks.find((c) => c.id === 'repetition')!;
    expect(rep.ok).toBe(false);
    expect(rep.severity).toBe('warn');
    expect(passes(checks)).toBe(true);
  });
});
