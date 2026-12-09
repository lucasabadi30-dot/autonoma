export type Runtime = 'managed' | 'sdk';

export interface RunUsage {
  inputTokens: bigint;
  outputTokens: bigint;
  cacheReadTokens: bigint;
  webSearches: number;
  /** USD micros (1e-6). Managed: list_cost cents × 10_000. SDK: total_cost_usd × 1e6. */
  costUsdMicros: bigint;
  runtimeMs: bigint;
}

export interface SubmitCall {
  tool: string;
  idempotencyKey: string | null;
  input: Record<string, unknown>;
  /** Parsed Ops API outcome from the tool result, if any (never trusted alone). */
  outcome: { ok: boolean; [k: string]: unknown } | null;
  isError: boolean;
}

export type RunStatus = 'running' | 'succeeded' | 'failed' | 'budget_reached' | 'requires_action';

export interface RunReport {
  runtime: Runtime;
  sessionId: string;
  status: RunStatus;
  usage: RunUsage;
  submit: SubmitCall | null;
  error: string | null;
  /** Managed runtime only: what the session says about itself (used to map deployment runs). */
  session?: {
    agentName: string | null;
    deploymentId: string | null;
    metadata: Record<string, string>;
    /** ISO timestamp the session was created (start of an adopted deployment run). */
    createdAt: string | null;
  };
}
