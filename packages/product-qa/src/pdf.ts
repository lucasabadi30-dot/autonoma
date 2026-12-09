import { PDFDict, PDFDocument, PDFName, PDFRef, PDFString, PDFHexString, PDFArray } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface PdfFont {
  name: string;
  embedded: boolean;
}

export interface PdfInspection {
  pages: number;
  /** Plain text per page (index 0 = page 1). */
  pageTexts: string[];
  fonts: PdfFont[];
  /** 1-based page numbers with no text at all (and no images). */
  blankPages: number[];
  /** URI link targets found in annotations. */
  links: string[];
  bytes: number;
}

export async function inspectPdf(pdf: Uint8Array): Promise<PdfInspection> {
  const task = getDocument({
    data: new Uint8Array(pdf),
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  const doc = await task.promise;
  const pageTexts: string[] = [];
  const blankPages: number[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      const text = tc.items
        .map((it) => ('str' in it ? it.str + (it.hasEOL ? '\n' : '') : ''))
        .join('')
        .trim();
      pageTexts.push(text);
      if (text.length === 0) {
        const ops = await page.getOperatorList();
        const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs');
        const hasImage = ops.fnArray.some(
          (f) => f === OPS.paintImageXObject || f === OPS.paintInlineImageXObject,
        );
        if (!hasImage) blankPages.push(i);
      }
    }
  } finally {
    await task.destroy();
  }
  const { fonts, links } = await fontsAndLinks(pdf);
  return { pages: pageTexts.length, pageTexts, fonts, blankPages, links, bytes: pdf.byteLength };
}

async function fontsAndLinks(pdf: Uint8Array): Promise<{ fonts: PdfFont[]; links: string[] }> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const ctx = doc.context;
  const deref = (v: unknown): unknown => (v instanceof PDFRef ? ctx.lookup(v) : v);
  const fonts = new Map<string, boolean>();
  const links = new Set<string>();
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const type = obj.get(PDFName.of('Type'));
    if (type === PDFName.of('Font')) {
      const subtype = obj.get(PDFName.of('Subtype'));
      if (subtype === PDFName.of('Type0') || subtype === PDFName.of('Type3')) continue;
      const base = obj.get(PDFName.of('BaseFont'));
      const name = base instanceof PDFName ? base.decodeText() : 'unknown';
      const fd = deref(obj.get(PDFName.of('FontDescriptor')));
      const embedded =
        fd instanceof PDFDict &&
        ['FontFile', 'FontFile2', 'FontFile3'].some((k) => fd.has(PDFName.of(k)));
      fonts.set(name, (fonts.get(name) ?? true) && embedded);
    }
    if (obj.get(PDFName.of('Subtype')) === PDFName.of('Link')) {
      const a = deref(obj.get(PDFName.of('A')));
      if (a instanceof PDFDict) {
        const uri = deref(a.get(PDFName.of('URI')));
        if (uri instanceof PDFString || uri instanceof PDFHexString) links.add(uri.decodeText());
      }
    }
  }
  // Pages may reference link annotations inline (not as indirect objects).
  for (const page of doc.getPages()) {
    const annots = deref(page.node.get(PDFName.of('Annots')));
    if (!(annots instanceof PDFArray)) continue;
    for (const ref of annots.asArray()) {
      const an = deref(ref);
      if (!(an instanceof PDFDict)) continue;
      const a = deref(an.get(PDFName.of('A')));
      if (a instanceof PDFDict) {
        const uri = deref(a.get(PDFName.of('URI')));
        if (uri instanceof PDFString || uri instanceof PDFHexString) links.add(uri.decodeText());
      }
    }
  }
  return { fonts: [...fonts].map(([name, embedded]) => ({ name, embedded })), links: [...links] };
}
