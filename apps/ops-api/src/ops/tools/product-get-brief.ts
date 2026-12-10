import { z } from 'zod';
import { disclaimersFor } from '@autonoma/config';
import { MAX_QUOTE_WORDS } from '@autonoma/shared';
import { defineTool, ToolInputError } from '../types.js';
import { loadProduct, ProductId } from './product-common.js';

const GENERATED_FROM_SPEC = new Set(['spreadsheet', 'calendar']);

interface SectionRow {
  section_key: string;
  chapter_index: number;
  section_index: number;
  chapter_title: string;
  title: string | null;
  brief: string;
  target_words: number;
  required_source_ids: string[];
  status: string;
  word_count: number | null;
  check_markers: number;
  markdown: string | null;
  component_key: string;
}

/**
 * Everything a product agent needs: the approved opportunity, the sources it may cite (only
 * verified ones), the outline, components and sections. Text of sections only on request.
 */
export const productGetBrief = defineTool({
  name: 'product_get_brief',
  description:
    'Devuelve el brief del producto: oportunidad aprobada, fuentes verificadas que podés citar (con su id), índice, componentes, ' +
    'secciones con su estado y los descargos obligatorios. Pedí el texto de secciones con include_markdown y section_keys.',
  effect: 'read',
  input: z.strictObject({
    product_id: ProductId,
    section_keys: z.array(z.string().max(80)).max(30).optional(),
    include_markdown: z.boolean().default(false),
  }),
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    const [opp] = p.opportunity_id
      ? await ctx.sql<
          {
            key: string | null;
            title: string;
            thesis_md: string;
            us_evidence: unknown;
            ar_evidence: unknown;
            proposed_format: unknown;
            price_hypothesis_cents: string | null;
            total_score: string;
            finding_ids: string[];
          }[]
        >`
          select key, title, thesis_md, us_evidence, ar_evidence, proposed_format,
                 price_hypothesis_cents::text, total_score::text, finding_ids
          from opportunities where id = ${p.opportunity_id}`
      : [];
    const findings = opp?.finding_ids.length
      ? await ctx.sql<
          { id: string; kind: string; market: string; title: string; summary: string | null }[]
        >`
          select id, kind, market, title, data->>'summary' as summary
          from research_findings where id = any(${opp.finding_ids})`
      : [];
    const sources = p.source_ids.length
      ? await ctx.sql<
          {
            id: string;
            url: string;
            title: string;
            publisher: string | null;
            excerpt: string | null;
            reliability: string;
          }[]
        >`
          select id, url, title, publisher, excerpt, reliability from sources
          where id = any(${p.source_ids}) and verify_status in ('verified','blocked')
          order by reliability, title`
      : [];
    const components = await ctx.sql<
      {
        component_key: string;
        kind: string;
        title: string;
        offer_role: string | null;
        status: string;
        spec: Record<string, unknown>;
      }[]
    >`
      select component_key, kind, title, offer_role, status, spec from product_components
      where product_id = ${p.id} order by sort_order`;
    const sections = await ctx.sql<SectionRow[]>`
      select s.section_key, s.chapter_index, s.section_index, s.chapter_title, s.title, s.brief, s.target_words,
             s.required_source_ids, s.status, s.word_count, s.check_markers, s.markdown, c.component_key
      from product_sections s join product_components c on c.id = s.component_id
      where c.product_id = ${p.id}
      order by c.sort_order, s.chapter_index, s.section_index`;
    const wanted = input.section_keys ? new Set(input.section_keys) : null;
    if (wanted) {
      const known = new Set(sections.map((s) => s.section_key));
      const unknown = [...wanted].filter((k) => !known.has(k));
      if (unknown.length) throw new ToolInputError(`unknown section_keys: ${unknown.join(', ')}`);
    }
    const outline = (p.outline ?? null) as { promise?: string; bump_pitch?: string } | null;
    const [compliance] = await ctx.sql<{ compliance_report: unknown }[]>`
      select compliance_report from products where id = ${p.id}`;
    return {
      data: {
        product: {
          id: p.id,
          status: p.status,
          style: p.style,
          risk_flags: p.risk_flags,
          outline_set: p.outline !== null,
        },
        opportunity: opp
          ? {
              key: opp.key,
              title: opp.title,
              thesis_md: opp.thesis_md,
              us_evidence: opp.us_evidence,
              ar_evidence: opp.ar_evidence,
              proposed_format: opp.proposed_format,
              price_hypothesis_ars: opp.price_hypothesis_cents
                ? Number(opp.price_hypothesis_cents) / 100
                : null,
              total_score: Number(opp.total_score),
            }
          : null,
        findings,
        sources,
        rules: {
          cite_with: '[[SRC:<source id>]] justo después de la afirmación',
          mark_claims_with:
            '[[CHECK]] o [[CHECK: qué verificar]] en cada dato que el fact-checker debe confirmar',
          max_quote_words: MAX_QUOTE_WORDS,
          max_words_per_session: ctx.services.product.writing.max_words_per_session,
          required_disclaimers: disclaimersFor(ctx.services.product, p.risk_flags),
        },
        offer: {
          promise: outline?.promise ?? null,
          bump_pitch: outline?.bump_pitch ?? null,
        },
        // Components without sections (spreadsheet, calendar, …) are generated by code from their
        // spec at the design step, after compliance: their spec is what the buyer will receive.
        components: components.map(({ spec, ...c }) =>
          GENERATED_FROM_SPEC.has(c.kind)
            ? { ...c, generated_from_spec_at_design_step: true, spec }
            : c,
        ),
        sections: sections
          .filter((s) => !wanted || wanted.has(s.section_key))
          .map((s) => ({
            section_key: s.section_key,
            component_key: s.component_key,
            chapter: s.chapter_index + 1,
            chapter_title: s.chapter_title,
            title: s.title,
            brief: s.brief,
            target_words: s.target_words,
            required_source_ids: s.required_source_ids,
            status: s.status,
            word_count: s.word_count,
            check_markers: s.check_markers,
            ...(input.include_markdown ? { markdown: s.markdown } : {}),
          })),
        compliance_report: compliance?.compliance_report ?? null,
      },
      verified: true,
      verification:
        'read from products, opportunities, sources, product_components and product_sections',
    };
  },
});
