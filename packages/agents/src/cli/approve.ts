import { loadConfig } from '@autonoma/config';
import { createSql } from '@autonoma/db';
import { approveOpportunity } from '../pipeline.js';
import { cliArgs, out, requireEnv } from './args.js';

// Usage: agents:approve -- --env staging --opportunity <key> --by <who> --reason "<why>"
// Approves a scored opportunity and opens its product pipeline (§9.1 `approved`), within
// max_parallel_pipelines and one live pipeline per niche. Idempotent per opportunity.
const { values } = cliArgs({
  opportunity: { type: 'string' },
  by: { type: 'string' },
  reason: { type: 'string' },
});
const key = String(values.opportunity ?? '');
if (!/^[a-z0-9][a-z0-9-]{2,80}$/.test(key)) throw new Error('--opportunity <key> is required');
const reason = String(values.reason ?? '').trim();
if (reason.length < 10) throw new Error('--reason (at least 10 characters) is required');
const config = loadConfig();
const sql = createSql(requireEnv('DATABASE_URL'));
try {
  const r = await approveOpportunity(sql, {
    opportunityKey: key,
    decidedBy: String(values.by ?? 'owner'),
    reason,
    maxParallelPipelines: config.defaults.cadence.max_parallel_pipelines,
  });
  out(
    `${r.created ? 'approved' : 'already approved'} ${key} | product=${r.productId} pipeline=${r.pipelineRunId}`,
  );
} finally {
  await sql.end();
}
