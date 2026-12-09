import Anthropic from '@anthropic-ai/sdk';
import { tasks } from '@trigger.dev/sdk';
import type { AnthropicWebhookDeps, AnthropicWebhookEvent } from './anthropic.js';

/** Signature check with the official SDK (Standard Webhooks headers, `whsec_` key). */
export function anthropicVerifier(signingKey: string): AnthropicWebhookDeps['verify'] {
  // The API key is never used here: unwrap() only checks the signature locally.
  const client = new Anthropic({
    apiKey: 'unused-for-webhook-verification',
    webhookKey: signingKey,
  });
  return (body, headers) => client.beta.webhooks.unwrap(body, { headers }) as AnthropicWebhookEvent;
}

/** Queues the worker's agent-session-finalize task; needs a "Trigger only" TRIGGER_SECRET_KEY. */
export const triggerFinalize: NonNullable<AnthropicWebhookDeps['enqueueFinalize']> = async (
  sessionId,
  eventId,
) => {
  await tasks.trigger(
    'agent-session-finalize',
    { sessionId },
    { idempotencyKey: `anthropic-webhook-${eventId}`, idempotencyKeyTTL: '7d' },
  );
};
