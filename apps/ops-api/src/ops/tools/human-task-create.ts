import { z } from 'zod';
import { newId } from '@autonoma/shared';
import { defineTool } from '../types.js';

const SECRET_REQUEST = /(contraseñ|password|api[\s_-]?key|token|clave secreta|secret)/i;

export const humanTaskCreate = defineTool({
  name: 'human_task_create',
  description:
    'Crea una tarea para el Dueño (algo que sólo una persona puede hacer: cuentas, verificaciones, aprobaciones). ' +
    'Nunca pidas contraseñas, claves ni tokens: el Dueño las carga directo en cada plataforma.',
  effect: 'internal',
  input: z.strictObject({
    kind: z.string().regex(/^[a-z][a-z0-9_]{2,60}$/),
    title: z.string().min(5).max(200),
    instructions_md: z.string().min(20).max(8000),
    blocking_entity_type: z.string().max(60).optional(),
    blocking_entity_id: z.uuid().optional(),
    due_at: z.iso.datetime({ offset: true }).optional(),
  }),
  handler: async (ctx, input) => {
    if (
      SECRET_REQUEST.test(`${input.title}\n${input.instructions_md}`) &&
      /pega|pegá|enviá|mandá|compart/i.test(input.instructions_md)
    ) {
      throw new Error('human tasks must not ask the owner to share secrets');
    }
    const [dup] = await ctx.sql<{ id: string }[]>`
      select id from human_tasks where status = 'open' and kind = ${input.kind} and title = ${input.title}`;
    if (dup) {
      return {
        data: { human_task_id: dup.id, deduplicated: true },
        verified: true,
        verification: 'existing open task with same kind and title',
      };
    }
    const id = newId();
    await ctx.sql`
      insert into human_tasks (id, kind, title, instructions_md, blocking_entity_type, blocking_entity_id, due_at)
      values (${id}, ${input.kind}, ${input.title}, ${input.instructions_md}, ${input.blocking_entity_type ?? null},
              ${input.blocking_entity_id ?? null}, ${input.due_at ?? null})`;
    const [row] = await ctx.sql<{ id: string }[]>`select id from human_tasks where id = ${id}`;
    return {
      data: { human_task_id: id, deduplicated: false },
      verified: row?.id === id,
      verification: 'read back human_tasks row by id',
    };
  },
});
