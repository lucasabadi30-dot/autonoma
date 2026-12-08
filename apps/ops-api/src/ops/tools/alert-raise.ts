import { z } from 'zod';
import { newId } from '@autonoma/shared';
import { defineTool } from '../types.js';

export const alertRaise = defineTool({
  name: 'alert_raise',
  description:
    'Levanta una alerta para el Dueño (info, warn, critical). Funciona aun con el kill switch activo.',
  effect: 'internal',
  input: z.strictObject({
    severity: z.enum(['info', 'warn', 'critical']),
    code: z.string().regex(/^[a-z][a-z0-9_]{2,60}$/, 'snake_case code'),
    message: z.string().min(5).max(2000),
    context: z.record(z.string(), z.unknown()).optional(),
  }),
  handler: async (ctx, input) => {
    const id = newId();
    const context = {
      ...(input.context ?? {}),
      raised_by: `agent:${ctx.caller.agent}`,
      correlation_id: ctx.correlationId,
    };
    await ctx.sql`insert into alerts (id, severity, code, message, context)
                  values (${id}, ${input.severity}, ${input.code}, ${input.message}, ${ctx.sql.json(context as never)})`;
    const [row] = await ctx.sql<{ id: string }[]>`select id from alerts where id = ${id}`;
    return {
      data: { alert_id: id },
      verified: row?.id === id,
      verification: 'read back alerts row by id',
    };
  },
});
