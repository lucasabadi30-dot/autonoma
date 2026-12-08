import type { SubmitCall } from './types.js';

/** Minimal structural shapes of the session events we read (verified 2026-12-08). */
export interface McpToolUseEvent {
  type: 'agent.mcp_tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
  mcp_server_name: string;
}
export interface McpToolResultEvent {
  type: 'agent.mcp_tool_result';
  mcp_tool_use_id: string;
  content?: { type: string; text?: string }[] | null;
  is_error?: boolean | null;
}
export type AnyEvent = McpToolUseEvent | McpToolResultEvent | { type: string };

export const OPS_MCP_SERVER_NAME = 'ops';

/**
 * Find the agent's final `*_submit_result` call on the Ops API (last one wins)
 * and its result. The worker cross-checks it against audit_log by
 * idempotency_key before marking output_valid (ADR-0002 D5).
 */
export function extractSubmit(
  events: readonly AnyEvent[],
  serverName = OPS_MCP_SERVER_NAME,
): SubmitCall | null {
  const uses = events.filter(
    (e): e is McpToolUseEvent =>
      e.type === 'agent.mcp_tool_use' &&
      (e as McpToolUseEvent).mcp_server_name === serverName &&
      (e as McpToolUseEvent).name.endsWith('_submit_result'),
  );
  const use = uses.at(-1);
  if (!use) return null;
  const result = events.find(
    (e): e is McpToolResultEvent =>
      e.type === 'agent.mcp_tool_result' && (e as McpToolResultEvent).mcp_tool_use_id === use.id,
  );
  let outcome: SubmitCall['outcome'] = null;
  const text = result?.content?.find((c) => c.type === 'text')?.text;
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && 'ok' in parsed)
        outcome = parsed as SubmitCall['outcome'];
    } catch {
      outcome = null;
    }
  }
  const key = use.input.idempotency_key;
  return {
    tool: use.name,
    idempotencyKey: typeof key === 'string' ? key : null,
    input: use.input,
    outcome,
    isError: result?.is_error === true || outcome?.ok === false,
  };
}
