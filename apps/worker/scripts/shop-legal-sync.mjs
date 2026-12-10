#!/usr/bin/env node
// Runs shop-legal-sync on the deployed worker (store policies + botón de arrepentimiento, ADR-0013).
import { configure, runs, tasks } from '@trigger.dev/sdk';

if (!process.env.TRIGGER_SECRET_KEY) throw new Error('TRIGGER_SECRET_KEY is not set');
configure({ secretKey: process.env.TRIGGER_SECRET_KEY });

const handle = await tasks.trigger('shop-legal-sync', {});
process.stdout.write(`[legal] run ${handle.id}\n`);
const run = await runs.poll(handle, { pollIntervalMs: 5000 });
process.stdout.write(`[legal] ${run.status} ${JSON.stringify(run.output ?? run.error ?? null)}\n`);
process.exit(run.status === 'COMPLETED' ? 0 : 1);
