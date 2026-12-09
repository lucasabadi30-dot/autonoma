import type { PdfInspection } from './pdf.js';
import { describeClaims, fabricatedClaims } from '@autonoma/shared';
import { ngramOverlap, normalizeSpaces, repetitionRatio } from './text.js';

export interface QaCheck {
  id: string;
  ok: boolean;
  /** block: fails the gate; warn: reported only. */
  severity: 'block' | 'warn';
  detail: string;
}

export interface QaThresholds {
  min_useful_pages: number;
  useful_page_min_chars: number;
  max_similarity_ratio: number;
  max_repetition_ratio: number;
}

const check = (
  id: string,
  ok: boolean,
  detail: string,
  severity: QaCheck['severity'] = 'block',
): QaCheck => ({
  id,
  ok,
  severity,
  detail,
});

export const usefulPages = (pdf: PdfInspection, minChars: number): number =>
  pdf.pageTexts.filter((t) => t.replace(/\s+/g, '').length >= minChars).length;

export interface PdfExpectations {
  /** Chapter titles in order (ebook-like components). Empty: skip the TOC check. */
  chapterTitles: string[];
  /** Pages of useful content required (ebook main: thresholds.min_useful_pages; bonuses: lower). */
  minUsefulPages: number;
  requiredDisclaimers: string[];
}

/** §12.5 deterministic PDF checks. */
export function checkPdf(pdf: PdfInspection, exp: PdfExpectations, t: QaThresholds): QaCheck[] {
  const out: QaCheck[] = [];
  out.push(check('pdf_opens', pdf.pages > 0, `${pdf.pages} páginas`));
  const notEmbedded = pdf.fonts.filter((f) => !f.embedded).map((f) => f.name);
  out.push(
    check(
      'fonts_embedded',
      pdf.fonts.length > 0 && notEmbedded.length === 0,
      notEmbedded.length
        ? `sin embeber: ${notEmbedded.join(', ')}`
        : `${pdf.fonts.length} fuentes embebidas`,
    ),
  );
  out.push(
    check(
      'no_blank_pages',
      pdf.blankPages.length === 0,
      pdf.blankPages.length ? `en blanco: ${pdf.blankPages.join(', ')}` : 'ninguna',
    ),
  );
  const useful = usefulPages(pdf, t.useful_page_min_chars);
  out.push(
    check(
      'useful_pages',
      useful >= exp.minUsefulPages,
      `${useful} útiles (mínimo ${exp.minUsefulPages})`,
    ),
  );
  const badLinks = pdf.links.filter((l) => !/^(https?:\/\/|mailto:)/i.test(l));
  out.push(
    check(
      'links_valid',
      badLinks.length === 0,
      badLinks.length
        ? `no http(s): ${badLinks.join(', ')}`
        : `${pdf.links.length} enlaces http(s)`,
    ),
  );

  const all = normalizeSpaces(pdf.pageTexts.join(' '));
  const missing = exp.requiredDisclaimers.filter((d) => !all.includes(normalizeSpaces(d)));
  out.push(
    check(
      'disclaimers_present',
      missing.length === 0,
      missing.length
        ? `faltan ${missing.length} descargos`
        : `${exp.requiredDisclaimers.length} descargos`,
    ),
  );
  if (exp.chapterTitles.length) out.push(checkToc(pdf, exp.chapterTitles));
  return out;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The TOC numbers (Paged.js target-counter) must point at the page where each chapter starts. */
export function checkToc(pdf: PdfInspection, titles: string[]): QaCheck {
  const texts = pdf.pageTexts.map(normalizeSpaces);
  const tocIdx = texts.findIndex((p) => p.startsWith('Índice') || p.includes(' Índice '));
  if (tocIdx < 0) return check('toc_matches', false, 'no se encontró el índice');
  const toc = texts.slice(tocIdx, tocIdx + 4).join(' ');
  const problems: string[] = [];
  let from = tocIdx + 1;
  titles.forEach((raw, i) => {
    const title = normalizeSpaces(raw);
    const m = new RegExp(`${i + 1}\\. ${escapeRe(title)}\\s+(\\d+)`).exec(toc);
    if (!m) {
      problems.push(`cap. ${i + 1} sin número en el índice`);
      return;
    }
    const listed = Number(m[1]);
    let found = -1;
    for (let p = from; p < texts.length; p++) {
      if (texts[p]!.includes(title)) {
        found = p + 1;
        break;
      }
    }
    if (found < 0) problems.push(`cap. ${i + 1} no aparece en el PDF`);
    else {
      if (found !== listed) problems.push(`cap. ${i + 1}: índice ${listed}, real ${found}`);
      from = found;
    }
  });
  return check(
    'toc_matches',
    problems.length === 0,
    problems.length ? problems.join('; ') : `${titles.length} capítulos coinciden`,
  );
}

export interface ContentFacts {
  /** Full product text (Markdown of every section). */
  text: string;
  /** Excerpts of the sources the product cites (≤ 25 words each, §12.3). */
  sourceExcerpts: string[];
  unresolvedChecks: number;
  unknownCitations: string[];
}

/** §12.3 originality + [[CHECK]] resolution + citation integrity. */
export function checkContent(c: ContentFacts, t: QaThresholds): QaCheck[] {
  const overlap = ngramOverlap(c.text, c.sourceExcerpts);
  const rep = repetitionRatio(c.text);
  const claims = fabricatedClaims(c.text);
  return [
    check(
      'similarity',
      overlap.ratio < t.max_similarity_ratio,
      `${(overlap.ratio * 100).toFixed(2)}% de 5-gramas en fuentes (máx ${(t.max_similarity_ratio * 100).toFixed(0)}%)${
        overlap.examples.length ? `; ej.: "${overlap.examples[0]}"` : ''
      }`,
    ),
    check(
      'checks_resolved',
      c.unresolvedChecks === 0,
      `${c.unresolvedChecks} [[CHECK]] sin resolver`,
    ),
    check(
      'citations_known',
      c.unknownCitations.length === 0,
      c.unknownCitations.length
        ? `${c.unknownCitations.length} citas a fuentes que no son del producto`
        : 'todas las citas son fuentes del producto',
    ),
    check(
      'repetition',
      rep <= t.max_repetition_ratio,
      `${(rep * 100).toFixed(1)}% de texto repetido (máx ${(t.max_repetition_ratio * 100).toFixed(0)}%)`,
      'warn',
    ),
    check(
      'no_fabricated_claims',
      claims.length === 0,
      claims.length
        ? `prueba social o autoridad inventada: ${describeClaims(claims)}`
        : 'sin testimonios, credenciales, cifras de ventas ni garantías',
    ),
  ];
}

export const passes = (checks: QaCheck[]): boolean =>
  checks.every((c) => c.ok || c.severity === 'warn');
