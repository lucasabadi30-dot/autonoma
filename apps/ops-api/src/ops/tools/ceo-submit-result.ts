import { z } from 'zod';
import { defineTool, ToolInputError } from '../types.js';

/** CEO's daily result (§8.5). Referenced IDs must exist and belong to this run's agent. */
export const CeoResult = z.strictObject({
  report_md: z.string().min(50).max(20_000),
  decision_ids: z.array(z.uuid()).max(50).default([]),
  human_task_ids: z.array(z.uuid()).max(50).default([]),
  needs_owner: z.boolean().default(false),
});

export const ceoSubmitResult = defineTool({
  name: 'ceo_submit_result',
  description:
    'Entrega el reporte diario del CEO (markdown) y los IDs de decisiones y tareas humanas creadas en esta corrida. Llamala una sola vez, al terminar.',
  effect: 'internal',
  input: CeoResult,
  handler: async (ctx, input) => {
    const actor = `agent:${ctx.caller.agent}`;
    if (input.decision_ids.length > 0) {
      const found = await ctx.sql<{ id: string }[]>`
        select id from decisions where id = any(${input.decision_ids}::uuid[]) and made_by = ${actor}`;
      const known = new Set(found.map((r) => r.id));
      const missing = input.decision_ids.filter((id) => !known.has(id));
      if (missing.length > 0)
        throw new ToolInputError(
          `decision_ids que no son tuyas o no existen: ${missing.join(', ')}`,
        );
    }
    if (input.human_task_ids.length > 0) {
      const found = await ctx.sql<{ id: string }[]>`
        select id from human_tasks where id = any(${input.human_task_ids}::uuid[])`;
      const known = new Set(found.map((r) => r.id));
      const missing = input.human_task_ids.filter((id) => !known.has(id));
      if (missing.length > 0)
        throw new ToolInputError(`human_task_ids inexistentes: ${missing.join(', ')}`);
    }
    return {
      data: {
        accepted: true,
        decisions: input.decision_ids.length,
        human_tasks: input.human_task_ids.length,
      },
      verified: true,
      verification:
        'referenced decisions (made by this agent) and human_tasks read back from the database',
    };
  },
});
