import type Anthropic from '@anthropic-ai/sdk';
import { listCostCentsToMicros, usdToBudgetCents } from './money.js';
import { extractSubmit, type AnyEvent } from './submit.js';
import type { RunReport, RunStatus } from './types.js';

export interface StartManagedSession {
  agentId: string;
  environmentId: string;
  vaultIds: string[];
  budgetUsd: number;
  message: string;
  title?: string;
  /** Up to 16 pairs; we always send agent_run_id to link the session back. */
  metadata: Record<string, string>;
}

type Client = Pick<Anthropic, 'beta'>;

/** Managed Agents runtime (ADR-0001/0002). Stateless: the worker persists agent_runs. */
export class ManagedAgentRunner {
  constructor(private readonly client: Client) {}

  async start(opts: StartManagedSession): Promise<{ sessionId: string }> {
    const session = await this.client.beta.sessions.create({
      agent: opts.agentId,
      environment_id: opts.environmentId,
      vault_ids: opts.vaultIds,
      budget: {
        type: 'limit',
        max_list_cost: { amount: usdToBudgetCents(opts.budgetUsd), currency: 'USD' },
      },
      initial_events: [{ type: 'user.message', content: [{ type: 'text', text: opts.message }] }],
      metadata: opts.metadata,
      ...(opts.title ? { title: opts.title } : {}),
    });
    return { sessionId: session.id };
  }

  /** Read the session's real state (status, usage, events) after it idles or terminates. */
  async collect(sessionId: string): Promise<RunReport> {
    const session = await this.client.beta.sessions.retrieve(sessionId);
    const events: AnyEvent[] = [];
    let stop: string | null = null;
    for await (const ev of this.client.beta.sessions.events.list(sessionId)) {
      events.push(ev as AnyEvent);
      if (ev.type === 'session.status_idle') stop = ev.stop_reason?.type ?? null;
    }
    let status: RunStatus;
    if (session.status === 'running' || session.status === 'rescheduling') status = 'running';
    else if (session.status === 'terminated') status = 'failed';
    else if (stop === 'budget_reached') status = 'budget_reached';
    else if (stop === 'requires_action') status = 'requires_action';
    else if (stop === 'retries_exhausted' || stop === 'refusal') status = 'failed';
    else status = 'succeeded';

    const u = session.usage;
    return {
      runtime: 'managed',
      sessionId,
      status,
      usage: {
        inputTokens: BigInt(u.input_tokens ?? 0),
        outputTokens: BigInt(u.output_tokens ?? 0),
        cacheReadTokens: BigInt(u.cache_read_input_tokens ?? 0),
        webSearches: u.server_tool_use?.web_search_requests ?? 0,
        costUsdMicros: listCostCentsToMicros(u.list_cost?.amount),
        runtimeMs: BigInt(Math.round((u.active_seconds ?? 0) * 1000)),
      },
      submit: extractSubmit(events),
      error: status === 'failed' ? `session ${session.status}${stop ? ` (${stop})` : ''}` : null,
      session: {
        agentName: session.agent?.name ?? null,
        deploymentId: session.deployment_id ?? null,
        metadata: { ...(session.metadata ?? {}) } as Record<string, string>,
        createdAt: session.created_at ?? null,
      },
    };
  }

  /** ADR-0002 D5: one corrective nudge when the session ended without a valid submit. */
  async nudgeSubmit(sessionId: string, toolName: string): Promise<void> {
    await this.client.beta.sessions.events.send(sessionId, {
      events: [
        {
          type: 'user.message',
          content: [
            {
              type: 'text',
              text: `Terminaste sin un resultado válido. Llamá ahora a ${toolName} con el JSON del esquema (con idempotency_key) y nada más.`,
            },
          ],
        },
      ],
    });
  }
}
