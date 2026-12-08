import { z } from 'zod';
import { newId } from '@autonoma/shared';
import { defineTool } from '../types.js';

export const DECISION_KINDS = [
  'select_opportunity',
  'create_brand',
  'set_price',
  'launch',
  'scale',
  'pause',
  'kill',
  'reallocate',
  'retire_product',
  'other',
] as const;

export const decisionLog = defineTool({
  name: 'decision_log',
  description:
    'Registra una decisión de negocio con razonamiento, datos usados y resultado esperado medible con fecha de revisión.',
  effect: 'internal',
  input: z.strictObject({
    kind: z.enum(DECISION_KINDS),
    subject_type: z.string().min(1).max(60),
    subject_id: z.uuid().optional(),
    rationale_md: z.string().min(20).max(8000),
    inputs: z.record(z.string(), z.unknown()),
    expected_outcome: z.strictObject({
      metric: z.string().min(1),
      target: z.union([z.number(), z.string()]),
      comparison: z.enum(['gte', 'lte', 'eq']).default('gte'),
    }),
    review_at: z.iso.datetime({ offset: true }),
  }),
  handler: async (ctx, input) => {
    const id = newId();
    await ctx.sql`
      insert into decisions (id, made_by, kind, subject_type, subject_id, rationale_md, inputs, expected_outcome, review_at)
      values (${id}, ${`agent:${ctx.caller.agent}`}, ${input.kind}, ${input.subject_type}, ${input.subject_id ?? null},
              ${input.rationale_md}, ${ctx.sql.json(input.inputs as never)}, ${ctx.sql.json(input.expected_outcome as never)},
              ${input.review_at})`;
    const [row] = await ctx.sql<{ id: string }[]>`select id from decisions where id = ${id}`;
    return {
      data: { decision_id: id },
      verified: row?.id === id,
      verification: 'read back decisions row by id',
    };
  },
});
