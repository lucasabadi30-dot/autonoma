import type { Sql } from 'postgres';
import type { z } from 'zod';
import type { Logger } from 'pino';
import type { ToolServices } from './services.js';

/** ADR-0005 effect classes. Kill switch denies `external`. */
export type Effect = 'read' | 'internal' | 'external';

export interface AgentIdentity {
  agent: string;
  tokenId: string;
  scopes: readonly string[];
}

export interface ToolContext {
  sql: Sql;
  caller: AgentIdentity;
  correlationId: string;
  log: Logger;
  now: () => Date;
  services: ToolServices;
}

export interface ToolSuccess<T = unknown> {
  data: T;
  /** true only when the effect was read back from the source of truth. */
  verified: boolean;
  /** What was read to verify (table/row, external GET...). */
  verification: string;
}

export interface ToolDef<S extends z.ZodType = z.ZodType, T = unknown> {
  name: string;
  description: string;
  effect: Effect;
  input: S;
  handler: (ctx: ToolContext, input: z.infer<S>) => Promise<ToolSuccess<T>>;
}

export type ToolErrorCode =
  'forbidden' | 'invalid_input' | 'denied' | 'in_progress' | 'not_found' | 'internal_error';

export interface ToolOutcomeOk<T = unknown> {
  ok: true;
  tool: string;
  verified: boolean;
  verification: string;
  replayed: boolean;
  data: T;
}

export interface ToolOutcomeErr {
  ok: false;
  tool: string;
  error: { code: ToolErrorCode; status: number; message: string; reason?: string };
}

export type ToolOutcome<T = unknown> = ToolOutcomeOk<T> | ToolOutcomeErr;

/**
 * Thrown by a handler when the input is well-formed but refers to things that do not exist or
 * do not belong to the caller. The dispatcher answers 400 `invalid_input` with the message
 * (written for the agent, no internals) and audits it as such, so it never counts as `ok`.
 */
export class ToolInputError extends Error {
  override name = 'ToolInputError';
}

export function defineTool<S extends z.ZodType, T>(def: ToolDef<S, T>): ToolDef<S, T> {
  return def;
}
