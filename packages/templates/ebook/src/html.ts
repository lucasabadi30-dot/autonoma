import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { fontFaceCss } from './fonts.js';
import { CHECK_MARKER, countWords } from '@autonoma/shared';
import { escapeHtml, markdownToHtml, newCitationContext } from './markdown.js';
import {
  DEFAULT_THEME,
  EBOOK_STYLES,
  ebookCss,
  type BrandTheme,
  type EbookStyle,
} from './styles.js';

const require = createRequire(import.meta.url);

export const EbookSource = z.object({
  id: z.uuid(),
  title: z.string().min(1),
  url: z.url(),
  publisher: z.string().optional(),
});

export const EbookDoc = z.object({
  kind: z.enum(['ebook', 'bonus_ebook', 'guide', 'checklist']),
  title: z.string().min(3).max(140),
  subtitle: z.string().max(240).optional(),
  editionLabel: z.string().min(3).max(80),
  disclaimers: z.array(z.string().min(10).max(1200)).max(6),
  intro: z.string().optional(),
  chapters: z
    .array(
      z.object({
        title: z.string().min(2).max(160),
        objective: z.string().max(400).optional(),
        sections: z
          .array(z.object({ title: z.string().max(160).optional(), markdown: z.string() }))
          .min(1),
      }),
    )
    .min(1),
  sources: z.array(EbookSource),
});
export type EbookDoc = z.infer<typeof EbookDoc>;

export interface EbookBuild {
  html: string;
  words: number;
  chapters: number;
  /** Sources actually cited, in reference order. */
  citedSourceIds: string[];
  /** [[SRC:…]] uuids that are not in doc.sources (stripped from the output). */
  unknownCitations: string[];
  /** Remaining [[CHECK]] markers (render must refuse when > 0). */
  unresolvedChecks: number;
}

export function pagedPolyfillSource(): string {
  // pagedjs' exports map hides dist/: resolve the package root from its main entry.
  const root = dirname(dirname(require.resolve('pagedjs')));
  return readFileSync(join(root, 'dist', 'paged.polyfill.js'), 'utf8');
}

/** Builds a self-contained print HTML (fonts inline, Paged.js inline, no network). */
export function buildEbookHtml(
  input: EbookDoc,
  opts: { style: EbookStyle; theme?: BrandTheme; withPolyfill?: boolean },
): EbookBuild {
  const doc = EbookDoc.parse(input);
  if (!EBOOK_STYLES.includes(opts.style)) throw new Error(`unknown style ${opts.style}`);
  const theme = opts.theme ?? DEFAULT_THEME;
  const cites = newCitationContext(doc.sources.map((s) => s.id));

  let unresolvedChecks = 0;
  let words = 0;
  const md = (text: string): string => {
    unresolvedChecks += (text.match(CHECK_MARKER) ?? []).length;
    words += countWords(text);
    return markdownToHtml(text.replace(CHECK_MARKER, ''), cites);
  };

  const toc: string[] = [];
  const chapters = doc.chapters.map((ch, i) => {
    const id = `ch-${i + 1}`;
    toc.push(
      `<li><a href="#${id}"><span class="t">${i + 1}. ${escapeHtml(ch.title)}</span><span class="dots"></span></a></li>`,
    );
    const sections = ch.sections
      .map((s, j) => {
        const sid = `${id}-s${j + 1}`;
        if (s.title) {
          toc.push(
            `<li class="sub"><a href="#${sid}"><span class="t">${escapeHtml(s.title)}</span><span class="dots"></span></a></li>`,
          );
        }
        const heading = s.title ? `<h2 id="${sid}">${escapeHtml(s.title)}</h2>` : '';
        return `<section>${heading}${md(s.markdown)}</section>`;
      })
      .join('\n');
    return `<article class="chapter" id="${id}"><header><p class="kicker">Capítulo ${i + 1}</p><h1>${escapeHtml(ch.title)}</h1>${
      ch.objective ? `<p class="objective">${escapeHtml(ch.objective)}</p>` : ''
    }</header>${sections}</article>`;
  });

  const intro = doc.intro
    ? `<section class="front"><h2>Antes de empezar</h2>${md(doc.intro)}</section>`
    : '';

  const cited = [...cites.numbers.entries()].sort((a, b) => a[1] - b[1]);
  const byId = new Map(doc.sources.map((s) => [s.id.toLowerCase(), s]));
  const sourcesHtml = cited.length
    ? `<section class="sources"><h1>Fuentes</h1><ol>${cited
        .map(([id, n]) => {
          const s = byId.get(id)!;
          const pub = s.publisher ? `${escapeHtml(s.publisher)}. ` : '';
          return `<li id="src-${n}">${pub}${escapeHtml(s.title)}. <a href="${escapeHtml(s.url)}">${escapeHtml(s.url)}</a></li>`;
        })
        .join('')}</ol></section>`
    : '';

  const disclaimers = doc.disclaimers
    .map((d) => `<p class="disclaimer">${escapeHtml(d)}</p>`)
    .join('');
  const polyfill =
    opts.withPolyfill === false
      ? ''
      : `<script>${pagedPolyfillSource().replace(/<\/script/gi, '<\\/script')}</script>`;

  const html = `<!DOCTYPE html>
<html lang="es-AR"><head><meta charset="utf-8"><title>${escapeHtml(doc.title)}</title>
<style>${fontFaceCss()}</style><style>${ebookCss(opts.style, theme)}</style>
<script>window.PagedConfig={auto:true,after:function(flow){window.__pagedTotal=flow.total;window.__pagedDone=true;}};</script>
${polyfill}
</head><body>
<section class="cover"><div class="cover-inner"><div class="brand">${escapeHtml(theme.name)}</div><div class="bar"></div><h1>${escapeHtml(doc.title)}</h1>${
    doc.subtitle ? `<p class="subtitle">${escapeHtml(doc.subtitle)}</p>` : ''
  }<p class="edition">${escapeHtml(doc.editionLabel)}</p></div></section>
<section class="front"><h2>Importante</h2>${disclaimers}<p class="disclaimer">© ${escapeHtml(theme.name)}. Uso personal. Prohibida su reventa o distribución.</p></section>
<section class="front toc"><h2>Índice</h2><ol>${toc.join('')}</ol></section>
${intro}
${chapters.join('\n')}
${sourcesHtml}
</body></html>`;

  return {
    html,
    words,
    chapters: doc.chapters.length,
    citedSourceIds: cited.map(([id]) => id),
    unknownCitations: [...cites.unknown],
    unresolvedChecks,
  };
}
