import type { Logger } from 'pino';
import type { Sql } from 'postgres';
import { newId } from '@autonoma/shared';

/** The slice of a verified Anthropic webhook event this route uses. */
export interface AnthropicWebhookEvent {
  id: string;
  data: { type: string; id: string };
}

/** Session state changes after which the run must be read back and finalized. */
export const FINALIZE_ON = new Set([
  'session.status_idled',
  'session.status_terminated',
  'session.budget_reached',
  'session.requires_action',
]);

export interface AnthropicWebhookDeps {
  sql: Sql;
  log: Logger;
  /** Verifies `webhook-id`/`webhook-timestamp`/`webhook-signature` and parses; throws if invalid. */
  verify: (body: string, headers: Record<string, string>) => AnthropicWebhookEvent;
  /**
   * Queues agent-session-finalize (Trigger.dev, idempotent per event id). Null when the queue
   * is not configured: the 10-minute reconcile picks the session up instead.
   */
  enqueueFinalize: ((sessionId: string, eventId: string) => Promise<void>) | null;
}

export type WebhookResult =
  | { status: 400; body: { error: 'invalid_signature' } }
  | { status: 500; body: { error: 'enqueue_failed' } }
  | { status: 200; body: { ok: true; action: string; duplicate: boolean } };

/**
 * POST /internal/anthropic/webhook (§8.1, ADR-0002 D6). Events carry only type + id, so this
 * route never trusts content: it queues a finalize that reads the session back from the API.
 * Any non-2xx makes Anthropic retry; 3xx would disable the endpoint, so none is ever returned.
 */
export async function handleAnthropicWebhook(
  deps: AnthropicWebhookDeps,
  body: string,
  headers: Record<string, string>,
): Promise<WebhookResult> {
  let event: AnthropicWebhookEvent;
  try {
    event = deps.verify(body, headers);
  } catch {
    deps.log.warn({ webhookId: headers['webhook-id'] }, 'anthropic webhook with invalid signature');
    return { status: 400, body: { error: 'invalid_signature' } };
  }
  const { type, id } = event.data;
  let action = 'ignored';
  if (FINALIZE_ON.has(type)) {
    action = deps.enqueueFinalize ? 'finalize_queued' : 'left_for_reconcile';
    if (deps.enqueueFinalize) {
      try {
        await deps.enqueueFinalize(id, event.id);
      } catch (e) {
        deps.log.error({ err: e, eventId: event.id }, 'could not queue agent-session-finalize');
        return { status: 500, body: { error: 'enqueue_failed' } };
      }
    }
  } else if (type === 'deployment_run.failed') {
    action = 'alerted';
  }

  // Record the delivery once (audit + dedupe). Enqueue is idempotent by event id, so a retry
  // that lands here again is harmless.
  const inserted = await deps.sql`
    insert into audit_log (id, actor, action, target_type, target_id, input, status, idempotency_key, correlation_id)
    values (${newId()}, 'anthropic:webhook', 'anthropic.webhook', ${type}, ${id},
            ${deps.sql.json({ type, id, action } as never)}, 'ok', ${event.id}, ${event.id})
    on conflict (action, idempotency_key) where idempotency_key is not null do nothing
    returning id`;
  const duplicate = inserted.length === 0;
  if (!duplicate && type === 'deployment_run.failed') {
    await deps.sql`insert into alerts (id, severity, code, message, context)
                   values (${newId()}, 'warn', 'deployment_run_failed',
                           'Una corrida programada de un agente no pudo arrancar',
                           ${deps.sql.json({ deployment_run_id: id } as never)})`;
  }
  return { status: 200, body: { ok: true, action, duplicate } };
}
