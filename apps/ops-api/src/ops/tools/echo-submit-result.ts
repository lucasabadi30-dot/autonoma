import { z } from 'zod';
import { defineTool } from '../types.js';

/**
 * Smoke agent's final result (Etapa 2). The payload is stored in audit_log by
 * the dispatcher; the worker links it to agent_runs when the session ends
 * (ADR-0002 D5: output_valid comes from this validated call, not free text).
 */
export const EchoResult = z.strictObject({
  run_ref: z.string().min(1).max(120),
  message: z.string().min(1).max(500),
  memory_hits: z.int().min(0),
});

export const echoSubmitResult = defineTool({
  name: 'echo_submit_result',
  description: 'Entrega el resultado final del agente smoke. Llamala una sola vez, al terminar.',
  effect: 'internal',
  input: EchoResult,
  handler: async (_ctx, input) => ({
    data: { accepted: true, run_ref: input.run_ref },
    verified: true,
    verification: 'payload validated against the echo result schema and stored in audit_log',
  }),
});
