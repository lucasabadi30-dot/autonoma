import { logger, schedules, task, tasks } from '@trigger.dev/sdk';
import {
  analysisRequest,
  finalizeSession,
  linkResearchRuns,
  pendingAnalyses,
  reconcileManagedRuns,
  runSdkAgent,
  startManagedRun,
} from '@autonoma/agents';
import { runWithAgentSdk } from '@autonoma/integration-anthropic';
import { SCHEDULE_TZ } from '@autonoma/shared';
import { z } from 'zod';
import { agentRuntime, missingAgentEnv } from '../agents/runtime.js';
import type { productPipelineAdvance } from './products.js';

const FinalizePayload = z.strictObject({ sessionId: z.string().min(1) });

/** Queued by the Ops API webhook route for each session end event (ADR-0002 D6). */
export const agentSessionFinalize = task({
  id: 'agent-session-finalize',
  maxDuration: 300,
  run: async (payload: z.infer<typeof FinalizePayload>) => {
    const { sessionId } = FinalizePayload.parse(payload);
    const rt = agentRuntime();
    const result = await finalizeSession({ ...rt.deps, managed: rt.managed }, sessionId);
    logger.info('agent session finalize', { sessionId, ...result });
    if (result.outcome === 'finalized') {
      await researchFollowUps();
      // A finished product-agent session may unblock its pipeline (ADR-0010).
      await tasks.trigger<typeof productPipelineAdvance>('product-pipeline-advance', {});
    }
    return result;
  },
});

/** Safety net for missed webhooks; off the :00 minute (§9.2). */
export const agentRunsReconcile = schedules.task({
  id: 'agent-runs-reconcile',
  cron: { pattern: '7-59/10 * * * *', timezone: SCHEDULE_TZ },
  maxDuration: 600,
  run: async () => {
    const missing = missingAgentEnv(process.env);
    if (missing.length > 0) {
      logger.warn('agents not configured; reconcile skipped', { missing });
      return { skipped: true, missing };
    }
    const rt = agentRuntime();
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const stats = await reconcileManagedRuns({
      ...rt.deps,
      managed: rt.managed,
      recentSessions: async function* () {
        for await (const s of rt.client.beta.sessions.list({
          'created_at[gte]': since,
          order: 'desc',
        }))
          yield { id: s.id, agentName: s.agent?.name ?? null };
      },
    });
    logger.info('agent runs reconcile', stats);
    if (stats.finalized > 0) await researchFollowUps();
    return stats;
  },
});

const RunPayload = z.strictObject({
  agent: z.string().regex(/^[a-z][a-z-]*$/),
  trigger: z.string().min(1).max(80),
  message: z.string().min(1).max(20_000),
  input: z.record(z.string(), z.unknown()).optional(),
});

/** Launch an agent on the configured runtime (AGENT_RUNTIME=managed|sdk). */
export const agentRun = task({
  id: 'agent-run',
  maxDuration: 3600,
  // A retry would launch a second session: failures are recorded, not retried.
  retry: { maxAttempts: 1 },
  run: async (payload: z.infer<typeof RunPayload>) => {
    const req = RunPayload.parse(payload);
    const rt = agentRuntime();
    if (rt.runtime === 'sdk') {
      return runSdkAgent(
        {
          ...rt.deps,
          sources: rt.sources,
          opsApiUrl: rt.opsApiUrl as string,
          tokenSalt: rt.tokenSalt as string,
          runSdk: runWithAgentSdk,
        },
        req,
      );
    }
    return startManagedRun({ ...rt.deps, managed: rt.managed, resolver: rt.resolver }, req);
  },
});

/**
 * ADR-0009: after a research run closes, link it to its session/cost and launch the
 * opportunity analyst once per completed AR run. Idempotent: the Trigger.dev idempotency key
 * names the run and the attempt, and pendingAnalyses skips runs already being analysed.
 */
async function researchFollowUps(): Promise<{ linked: number; launched: string[] }> {
  const rt = agentRuntime();
  const linked = await linkResearchRuns(rt.deps.sql);
  const launched: string[] = [];
  for (const p of await pendingAnalyses(rt.deps.sql)) {
    await agentRun.trigger(analysisRequest(p), {
      idempotencyKey: `analyst-${p.arRunRef}-${p.attempt}`,
      idempotencyKeyTTL: '7d',
    });
    launched.push(p.arRunRef);
  }
  if (linked || launched.length) logger.info('research follow-ups', { linked, launched });
  return { linked, launched };
}

/** Safety net for the event trigger (e.g. a missed webhook); off the :00 minute (§9.2). */
export const researchFollowUpsTask = schedules.task({
  id: 'research-follow-ups',
  cron: { pattern: '13,43 * * * *', timezone: SCHEDULE_TZ },
  maxDuration: 300,
  run: async () => {
    const missing = missingAgentEnv(process.env);
    if (missing.length > 0) return { skipped: true, missing };
    return researchFollowUps();
  },
});
