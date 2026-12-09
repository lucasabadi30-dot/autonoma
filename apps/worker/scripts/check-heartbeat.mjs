#!/usr/bin/env node
// Prints the latest worker-heartbeat runs (the worker's /health, §9.2) using
// TRIGGER_SECRET_KEY of the deployed environment. Exits 1 if none succeeded
// in the last hour.
import { configure, runs } from '@trigger.dev/sdk';

if (!process.env.TRIGGER_SECRET_KEY) throw new Error('TRIGGER_SECRET_KEY is not set');
configure({ secretKey: process.env.TRIGGER_SECRET_KEY });

const page = await runs.list({ taskIdentifier: 'worker-heartbeat', period: '1h', limit: 10 });
const items = page.data;
for (const r of items) {
  process.stdout.write(`[heartbeat] ${r.createdAt.toISOString()} ${r.status} ${r.id}\n`);
}
const ok = items.some((r) => r.status === 'COMPLETED');
process.stdout.write(`[heartbeat] ${ok ? 'ok' : 'no completed run in the last hour'}\n`);
process.exit(ok ? 0 : 1);
