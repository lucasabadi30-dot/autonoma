import { createMcpHandler, McpServer, type AuthInfo } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { Logger } from 'pino';
import type { Sql } from 'postgres';
import { dispatch } from '../ops/dispatcher.js';
import type { ToolServices } from '../ops/services.js';
import type { AgentIdentity, ToolDef } from '../ops/types.js';
import { BUILD } from '../version.js';

const IDEMPOTENCY_FIELD = z
  .string()
  .min(8)
  .max(200)
  .describe(
    'Clave única por intento lógico; repetirla devuelve el mismo resultado sin repetir el efecto.',
  );

export interface McpDeps {
  sql: Sql;
  tools: ReadonlyMap<string, ToolDef>;
  log: Logger;
  services: ToolServices;
}

interface Extra {
  identity: AgentIdentity;
  correlationId: string;
}

export function toAuthInfo(identity: AgentIdentity, correlationId: string): AuthInfo {
  const extra: Extra = { identity, correlationId };
  // The token itself never travels past the auth middleware.
  return {
    token: 'redacted',
    clientId: identity.agent,
    scopes: [...identity.scopes],
    extra: { ...extra },
  };
}

function schemaFor(tool: ToolDef): z.ZodType {
  if (tool.effect === 'read') return tool.input;
  const obj = tool.input as unknown as z.ZodObject;
  return obj.extend({ idempotency_key: IDEMPOTENCY_FIELD });
}

/** Stateless MCP handler; one McpServer per request, scoped to the caller (ADR-0005). */
export function createOpsMcpHandler(deps: McpDeps) {
  return createMcpHandler(({ authInfo }) => {
    const extra = authInfo?.extra as Extra | undefined;
    if (!extra) throw new Error('MCP request reached the handler without authentication');
    const server = new McpServer({ name: 'autonoma-ops', version: BUILD.commit });
    for (const tool of deps.tools.values()) {
      if (!extra.identity.scopes.includes(tool.name)) continue;
      server.registerTool(
        tool.name,
        { description: tool.description, inputSchema: schemaFor(tool) as never },
        (async (args: unknown) => {
          const outcome = await dispatch(
            deps.tools,
            {
              sql: deps.sql,
              caller: extra.identity,
              correlationId: extra.correlationId,
              log: deps.log,
              now: () => new Date(),
              services: deps.services,
            },
            tool.name,
            args,
          );
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(outcome) }],
            structuredContent: outcome as unknown as Record<string, unknown>,
            isError: !outcome.ok,
          };
        }) as never,
      );
    }
    return server;
  });
}
