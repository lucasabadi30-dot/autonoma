import { z } from 'zod';
import { defineTool, ToolInputError } from '../types.js';
import { loadProduct, ProductId } from './product-common.js';
import { ComplianceVerdict } from './product-compliance-report.js';
import { SectionKey } from './product-write-section.js';

const Summary = z.string().min(30).max(4000);

async function sectionStatuses(
  sql: Parameters<Parameters<typeof defineTool>[0]['handler']>[0]['sql'],
  productId: string,
  keys: string[],
): Promise<Map<string, string>> {
  const rows = await sql<{ section_key: string; status: string }[]>`
    select s.section_key, s.status from product_sections s join product_components c on c.id = s.component_id
    where c.product_id = ${productId} and s.section_key = any(${keys})`;
  return new Map(rows.map((r) => [r.section_key, r.status]));
}

export const ArchitectResult = z.strictObject({ product_id: ProductId, summary_md: Summary });
export const productArchitectSubmitResult = defineTool({
  name: 'product_architect_submit_result',
  description:
    'Resultado final de product-architect: confirma que el índice quedó guardado con product_set_outline. Una sola vez, al terminar.',
  effect: 'internal',
  input: ArchitectResult,
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    if (p.outline === null)
      throw new ToolInputError('no outline saved: call product_set_outline first');
    const [n] = await ctx.sql<{ sections: number }[]>`
      select count(*)::int as sections from product_sections s join product_components c on c.id = s.component_id
      where c.product_id = ${p.id}`;
    return {
      data: { product_id: p.id, sections: n?.sections ?? 0 },
      verified: true,
      verification: 'products.outline and sections read back',
    };
  },
});

export const WriterResult = z.strictObject({
  product_id: ProductId,
  section_keys: z.array(SectionKey).min(1).max(30),
  summary_md: Summary,
});
export const contentWriterSubmitResult = defineTool({
  name: 'content_writer_submit_result',
  description:
    'Resultado final de content-writer: las secciones que escribiste en esta sesión. Una sola vez, al terminar.',
  effect: 'internal',
  input: WriterResult,
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    const st = await sectionStatuses(ctx.sql, p.id, input.section_keys);
    const missing = input.section_keys.filter(
      (k) => !['written', 'fact_checked'].includes(st.get(k) ?? ''),
    );
    if (missing.length)
      throw new ToolInputError(
        `sections not written (save them with product_write_section): ${missing.join(', ')}`,
      );
    return {
      data: { product_id: p.id, sections: input.section_keys.length },
      verified: true,
      verification: 'section statuses read back',
    };
  },
});

export const FactCheckerResult = WriterResult;
export const factCheckerSubmitResult = defineTool({
  name: 'fact_checker_submit_result',
  description:
    'Resultado final de fact-checker: las secciones que verificaste en esta sesión. Una sola vez, al terminar.',
  effect: 'internal',
  input: FactCheckerResult,
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    const st = await sectionStatuses(ctx.sql, p.id, input.section_keys);
    const missing = input.section_keys.filter((k) => st.get(k) !== 'fact_checked');
    if (missing.length)
      throw new ToolInputError(
        `sections not fact-checked (use product_fact_report): ${missing.join(', ')}`,
      );
    return {
      data: { product_id: p.id, sections: input.section_keys.length },
      verified: true,
      verification: 'section statuses read back',
    };
  },
});

export const ComplianceResult = z.strictObject({
  product_id: ProductId,
  verdict: ComplianceVerdict,
  summary_md: Summary,
});
export const complianceSubmitResult = defineTool({
  name: 'compliance_submit_result',
  description:
    'Resultado final de compliance-reviewer: el veredicto que guardaste con product_compliance_report. Una sola vez, al terminar.',
  effect: 'internal',
  input: ComplianceResult,
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    const [row] = await ctx.sql<{ verdict: string | null }[]>`
      select compliance_report->>'verdict' as verdict from products where id = ${p.id}`;
    if (row?.verdict !== input.verdict)
      throw new ToolInputError(
        `saved verdict is ${row?.verdict ?? 'none'}: call product_compliance_report first`,
      );
    return {
      data: { product_id: p.id, verdict: input.verdict },
      verified: true,
      verification: 'products.compliance_report read back',
    };
  },
});
