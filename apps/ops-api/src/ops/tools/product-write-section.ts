import { z } from 'zod';
import {
  citedSourceIds,
  countCheckMarkers,
  countWords,
  describeClaims,
  fabricatedClaims,
  longQuotes,
  MAX_COPIED_RUN_WORDS,
  MAX_QUOTE_WORDS,
  ngramOverlap,
} from '@autonoma/shared';
import { defineTool, ToolInputError, type ToolContext } from '../types.js';
import {
  assertEditable,
  citableSourceIds,
  loadProduct,
  ProductId,
  sourceExcerpts,
  type ProductRow,
} from './product-common.js';

export const SectionKey = z.string().regex(/^[a-z][a-z0-9-]{1,40}\/c\d{2}-s\d{2}$/);

interface SectionRow {
  id: string;
  section_key: string;
  target_words: number;
  status: string;
  revision: number;
}

export async function loadSection(
  ctx: ToolContext,
  p: ProductRow,
  key: string,
): Promise<SectionRow> {
  const [s] = await ctx.sql<SectionRow[]>`
    select s.id, s.section_key, s.target_words, s.status, s.revision
    from product_sections s join product_components c on c.id = s.component_id
    where c.product_id = ${p.id} and s.section_key = ${key}`;
  if (!s) throw new ToolInputError(`unknown section_key ${key} (see product_get_brief)`);
  return s;
}

/**
 * Rules every stored section text must meet (§12.2–12.3). Returns the cited source ids.
 * `lengthBand` is relative to the section's target words.
 */
export async function validateSectionText(
  ctx: ToolContext,
  p: ProductRow,
  markdown: string,
  target: number,
  lengthBand: [number, number],
  extraAllowed: readonly string[] = [],
): Promise<{ words: number; cited: string[]; checks: number }> {
  const words = countWords(markdown);
  const [lo, hi] = [Math.floor(target * lengthBand[0]), Math.ceil(target * lengthBand[1])];
  if (words < lo || words > hi)
    throw new ToolInputError(`section has ${words} words; expected ${lo}–${hi} (target ${target})`);
  if (/<\/?[a-z][^>]*>/i.test(markdown))
    throw new ToolInputError('use Markdown only: HTML tags are not allowed');
  const claims = fabricatedClaims(markdown);
  if (claims.length)
    throw new ToolInputError(
      `invented social proof or authority is not allowed (§8.4 rule 1): ${describeClaims(claims)}. Rewrite as general advice`,
    );
  const allowed = new Set([...(await citableSourceIds(ctx, p)), ...extraAllowed]);
  const cited = citedSourceIds(markdown);
  const unknown = cited.filter((id) => !allowed.has(id));
  if (unknown.length)
    throw new ToolInputError(
      `cites sources that are not this product's verified sources: ${unknown.join(', ')}`,
    );
  const quotes = longQuotes(markdown);
  if (quotes.length)
    throw new ToolInputError(
      `quotes longer than ${MAX_QUOTE_WORDS} words are not allowed; paraphrase: "${quotes[0]}…"`,
    );
  const overlap = ngramOverlap(markdown, await sourceExcerpts(ctx, [...allowed]));
  if (overlap.longestRun >= MAX_COPIED_RUN_WORDS)
    throw new ToolInputError(
      `repeats source excerpts word for word (${overlap.longestRun} words in a row, e.g. "${overlap.examples[0]}"); quote it in “…” (max ${MAX_QUOTE_WORDS} words) or rewrite in your own words`,
    );
  if (overlap.ratio >= ctx.services.product.qa.max_similarity_ratio)
    throw new ToolInputError(
      `${(overlap.ratio * 100).toFixed(1)}% of the text repeats source excerpts word for word (e.g. "${overlap.examples[0]}"); rewrite in your own words`,
    );
  return { words, cited, checks: countCheckMarkers(markdown) };
}

export const productWriteSection = defineTool({
  name: 'product_write_section',
  description:
    'Guarda el texto (Markdown) de una sección del producto. Citá fuentes con [[SRC:<id>]] y marcá cada dato a verificar con [[CHECK]]. ' +
    'Se valida: largo (60–150% de target_words), sólo fuentes del producto, citas textuales ≤ 25 palabras, sin copiar texto de las fuentes, ' +
    'sin HTML. Si la respuesta es un error, corregí y volvé a guardar la misma sección.',
  effect: 'internal',
  input: z.strictObject({
    product_id: ProductId,
    section_key: SectionKey,
    markdown: z.string().min(200).max(30_000),
  }),
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    assertEditable(p);
    const s = await loadSection(ctx, p, input.section_key);
    const v = await validateSectionText(ctx, p, input.markdown, s.target_words, [0.6, 1.5]);
    const [row] = await ctx.sql<{ status: string; word_count: number; revision: number }[]>`
      update product_sections set markdown = ${input.markdown}, source_ids = ${v.cited}, word_count = ${v.words},
        check_markers = ${v.checks}, status = 'written', revision = revision + 1, fact_report = null
      where id = ${s.id}
      returning status, word_count, revision`;
    return {
      data: {
        section_key: s.section_key,
        words: v.words,
        cited_sources: v.cited.length,
        check_markers: v.checks,
        revision: row?.revision,
        ...(v.checks === 0
          ? {
              warning:
                'no [[CHECK]] markers: mark every factual claim (numbers, prices, norms) for the fact-checker',
            }
          : {}),
      },
      verified: row?.status === 'written' && row.word_count === v.words,
      verification: 'product_sections row read back after update',
    };
  },
});
