/**
 * Pure heartbeat logic, kept outside the Trigger.dev task so it is unit-testable.
 * The worker has no HTTP surface: its "/health" is this task succeeding on
 * schedule, optionally pinging an uptime monitor's push URL (§19).
 */
export interface HeartbeatResult {
  service: 'worker';
  at: string;
  commit: string;
  pinged: boolean;
}

export async function heartbeat(
  now: Date,
  env: NodeJS.ProcessEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<HeartbeatResult> {
  const url = env.WORKER_HEARTBEAT_URL;
  let pinged = false;
  if (url) {
    const res = await fetchImpl(url, { method: 'GET', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`heartbeat ping failed with HTTP ${res.status}`);
    pinged = true;
  }
  return {
    service: 'worker',
    at: now.toISOString(),
    commit: env.TRIGGER_DEPLOYMENT_VERSION ?? 'dev',
    pinged,
  };
}
