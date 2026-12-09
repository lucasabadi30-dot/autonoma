import { z } from 'zod';
import { countCheckMarkers } from '@autonoma/shared';
import { defineTool, ToolInputError } from '../types.js';
import { assertEditable, citableSourceIds, loadProduct, ProductId } from './product-common.js';
import { loadSection, SectionKey, validateSectionText } from './product-write-section.js';
import { normalizeUrl, SourceInput, upsertSources } from './source-store.js';

const Claim = z.strictObject({
  claim: z.string().min(5).max(400),
  verdict: z.enum(['supported', 'corrected', 'removed']),
  source_ids: z.array(z.uuid()).max(4).default([]),
  note: z.string().max(600).optional(),
});

/**
 * fact-checker's verdict for one section (§12.2 step 3): every [[CHECK]] resolved, claims kept
 * only with a verified source, new sources verified like research sources before use.
 */
export const productFactReport = defineTool({
  name: 'product_fact_report',
  description:
    'Guarda la verificación de una sección: cada afirmación marcada con su veredicto (supported/corrected/removed) y fuentes, ' +
    'y el texto revisado SIN marcas [[CHECK]]. Podés sumar fuentes nuevas en new_sources: se verifican (la página existe y el título ' +
    'coincide) y sólo las verificadas se pueden citar. Las afirmaciones supported/corrected necesitan al menos una fuente.',
  effect: 'internal',
  input: z.strictObject({
    product_id: ProductId,
    section_key: SectionKey,
    claims: z.array(Claim).max(60),
    revised_markdown: z.string().min(200).max(30_000),
    new_sources: z.array(SourceInput).max(6).default([]),
  }),
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    assertEditable(p);
    const s = await loadSection(ctx, p, input.section_key);
    if (s.status === 'pending')
      throw new ToolInputError(`section ${s.section_key} has not been written yet`);
    const [orig] = await ctx.sql<
      { check_markers: number }[]
    >`select check_markers from product_sections where id = ${s.id}`;
    if (input.claims.length < (orig?.check_markers ?? 0))
      throw new ToolInputError(
        `the section had ${orig?.check_markers} [[CHECK]] markers: report a verdict for each (got ${input.claims.length})`,
      );
    if (countCheckMarkers(input.revised_markdown) > 0)
      throw new ToolInputError(
        'revised_markdown still has [[CHECK]] markers: resolve or remove every one',
      );

    const stored = await upsertSources(ctx, input.new_sources);
    const newVerified = [...stored.values()]
      .filter((x) => x.verify_status === 'verified')
      .map((x) => x.id);
    const rejectedSources = input.new_sources
      .map((ns) => stored.get(normalizeUrl(ns.url))!)
      .filter((x) => x.verify_status !== 'verified')
      .map((x) => ({
        url: x.url,
        status: x.verify_status,
        detail: x.detail,
        page_title: x.page_title,
      }));

    const allowed = new Set([...(await citableSourceIds(ctx, p)), ...newVerified]);
    for (const c of input.claims) {
      if (c.verdict !== 'removed' && c.source_ids.length === 0)
        throw new ToolInputError(
          `claim "${c.claim.slice(0, 60)}" is ${c.verdict} but has no source_ids`,
        );
      const bad = c.source_ids.filter((id) => !allowed.has(id));
      if (bad.length)
        throw new ToolInputError(
          `claim "${c.claim.slice(0, 60)}" cites unverified/unknown sources: ${bad.join(', ')}`,
        );
    }
    const v = await validateSectionText(
      ctx,
      p,
      input.revised_markdown,
      s.target_words,
      [0.5, 1.6],
      newVerified,
    );

    const report = {
      claims: input.claims,
      supported: input.claims.filter((c) => c.verdict === 'supported').length,
      corrected: input.claims.filter((c) => c.verdict === 'corrected').length,
      removed: input.claims.filter((c) => c.verdict === 'removed').length,
      new_sources: newVerified,
      rejected_sources: rejectedSources,
      checked_at: ctx.now().toISOString(),
    };
    await ctx.sql.begin(async (tx) => {
      if (newVerified.length)
        await tx`
          update products set source_ids = (select array_agg(distinct x) from unnest(source_ids || ${newVerified}::uuid[]) x)
          where id = ${p.id}`;
      await tx`
        update product_sections set markdown = ${input.revised_markdown}, source_ids = ${v.cited}, word_count = ${v.words},
          check_markers = 0, status = 'fact_checked', fact_report = ${tx.json(report as never)}
        where id = ${s.id}`;
    });
    const [row] = await ctx.sql<
      { status: string }[]
    >`select status from product_sections where id = ${s.id}`;
    return {
      data: {
        section_key: s.section_key,
        words: v.words,
        supported: report.supported,
        corrected: report.corrected,
        removed: report.removed,
        new_verified_sources: newVerified,
        rejected_sources: rejectedSources,
      },
      verified: row?.status === 'fact_checked',
      verification: 'product_sections status read back; new sources checked by the verifier',
    };
  },
});
