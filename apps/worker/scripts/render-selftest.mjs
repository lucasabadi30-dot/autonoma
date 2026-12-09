#!/usr/bin/env node
// Runs product-render-selftest on the deployed worker (Chromium + Paged.js + fonts + LibreOffice)
// with TRIGGER_SECRET_KEY of that environment and waits for the result (ADR-0010).
import { configure, runs, tasks } from '@trigger.dev/sdk';

if (!process.env.TRIGGER_SECRET_KEY) throw new Error('TRIGGER_SECRET_KEY is not set');
configure({ secretKey: process.env.TRIGGER_SECRET_KEY });

const handle = await tasks.trigger('product-render-selftest', {});
process.stdout.write(`[selftest] run ${handle.id}\n`);
const run = await runs.poll(handle, { pollIntervalMs: 5000 });
process.stdout.write(
  `[selftest] ${run.status} ${JSON.stringify(run.output ?? run.error ?? null)}\n`,
);
process.exit(run.status === 'COMPLETED' ? 0 : 1);
