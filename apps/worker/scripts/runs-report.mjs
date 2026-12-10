#!/usr/bin/env node
// Prints the latest runs of the product/ads tasks with their status and a short output or error,
// using TRIGGER_SECRET_KEY of the deployed environment. No payloads or secrets.
import { configure, runs } from '@trigger.dev/sdk';

if (!process.env.TRIGGER_SECRET_KEY) throw new Error('TRIGGER_SECRET_KEY is not set');
configure({ secretKey: process.env.TRIGGER_SECRET_KEY });

const TASKS = [
  'product-pipelines',
  'product-pipeline-advance',
  'agent-run',
  'product-render',
  'product-rubric',
  'product-publish',
  'meta-launch-test',
  'governor-watch',
];
for (const task of TASKS) {
  const page = await runs.list({ taskIdentifier: task, period: '6h', limit: 4 });
  for (const r of page.data) {
    let detail = '';
    if (r.status !== 'EXECUTING' && r.status !== 'QUEUED') {
      const full = await runs.retrieve(r.id);
      const v = full.error ? { error: full.error.message } : full.output;
      detail = JSON.stringify(v ?? null).slice(0, 600);
    }
    process.stdout.write(`[runs] ${task} ${r.createdAt.toISOString()} ${r.status} ${detail}\n`);
  }
}
