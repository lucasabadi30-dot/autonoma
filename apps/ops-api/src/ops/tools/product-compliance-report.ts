import { z } from 'zod';
import { countWords, MAX_QUOTE_WORDS } from '@autonoma/shared';
import { defineTool, ToolInputError } from '../types.js';
import { loadProduct, ProductId } from './product-common.js';
import { SectionKey } from './product-write-section.js';

const Issue = z.strictObject({
  section_key: SectionKey.optional(),
  component_key: z.string().max(41).optional(),
  severity: z.enum(['minor', 'major', 'critical']),
  rule: z
    .string()
    .min(3)
    .max(80)
    .describe(
      'Regla incumplida: p. ej. "8.4-1 credenciales inventadas", "Meta: atributos personales".',
    ),
  quote: z
    .string()
    .max(300)
    .refine((q) => countWords(q) <= MAX_QUOTE_WORDS, `quote at most ${MAX_QUOTE_WORDS} words`)
    .optional(),
  fix: z.string().min(5).max(600).describe('Cambio concreto a aplicar.'),
});

export const ComplianceVerdict = z.enum(['pass', 'fix', 'block']);

/** compliance-reviewer's review of a product (§8.5): pass | fix (with concrete changes) | block. */
export const productComplianceReport = defineTool({
  name: 'product_compliance_report',
  description:
    'Guarda la revisión de cumplimiento del producto (§8.4, políticas de Meta, Defensa del Consumidor): pass, fix (con cambios concretos ' +
    'por section_key) o block (riesgo que no se arregla editando). pass no admite problemas major/critical.',
  effect: 'internal',
  input: z
    .strictObject({
      entity: z.literal('product'),
      product_id: ProductId,
      verdict: ComplianceVerdict,
      issues: z.array(Issue).max(40),
      summary: z.string().min(20).max(3000),
    })
    .superRefine((r, ctx) => {
      if (r.verdict === 'pass' && r.issues.some((i) => i.severity !== 'minor'))
        ctx.addIssue({ code: 'custom', message: 'pass cannot have major or critical issues' });
      if (r.verdict === 'fix' && !r.issues.some((i) => i.section_key))
        ctx.addIssue({
          code: 'custom',
          message: 'fix needs at least one issue with the section_key to change',
        });
      if (r.verdict === 'block' && !r.issues.some((i) => i.severity === 'critical'))
        ctx.addIssue({ code: 'custom', message: 'block needs at least one critical issue' });
    }),
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    const keys = [...new Set(input.issues.flatMap((i) => (i.section_key ? [i.section_key] : [])))];
    // Revisions at review time: the pipeline knows a fix was applied when a revision moves on.
    const sectionRevisions: Record<string, number> = {};
    if (keys.length) {
      const rows = await ctx.sql<{ section_key: string; revision: number }[]>`
        select s.section_key, s.revision from product_sections s join product_components c on c.id = s.component_id
        where c.product_id = ${p.id} and s.section_key = any(${keys})`;
      for (const r of rows) sectionRevisions[r.section_key] = r.revision;
      const unknown = keys.filter((k) => !(k in sectionRevisions));
      if (unknown.length) throw new ToolInputError(`unknown section_keys: ${unknown.join(', ')}`);
    }
    const [prev] = await ctx.sql<{ round: number | null }[]>`
      select (compliance_report->>'round')::int as round from products where id = ${p.id}`;
    const report = {
      verdict: input.verdict,
      issues: input.issues,
      summary: input.summary,
      round: (prev?.round ?? 0) + 1,
      section_revisions: sectionRevisions,
      reviewed_by: ctx.caller.agent,
      reviewed_at: ctx.now().toISOString(),
    };
    await ctx.sql`update products set compliance_report = ${ctx.sql.json(report as never)} where id = ${p.id}`;
    const [row] = await ctx.sql<{ verdict: string }[]>`
      select compliance_report->>'verdict' as verdict from products where id = ${p.id}`;
    return {
      data: {
        product_id: p.id,
        verdict: input.verdict,
        round: report.round,
        issues: input.issues.length,
      },
      verified: row?.verdict === input.verdict,
      verification: 'products.compliance_report read back',
    };
  },
});
