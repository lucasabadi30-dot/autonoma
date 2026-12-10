import { createSql } from '@autonoma/db';
import { retryPipeline } from '../pipeline.js';
import { cliArgs, out, requireEnv } from './args.js';

// Usage: agents:retry -- --env staging --product <slug> --by <who> --reason "<why>"
// Reopens a failed product pipeline where it stopped (keeps the written content).
const { values } = cliArgs({
  product: { type: 'string' },
  by: { type: 'string' },
  reason: { type: 'string' },
});
const slug = String(values.product ?? '');
if (!/^[a-z0-9][a-z0-9-]{2,80}$/.test(slug)) throw new Error('--product <slug> is required');
const reason = String(values.reason ?? '').trim();
if (reason.length < 10) throw new Error('--reason (at least 10 characters) is required');
const sql = createSql(requireEnv('DATABASE_URL'));
try {
  const r = await retryPipeline(sql, {
    productSlug: slug,
    decidedBy: String(values.by ?? 'owner'),
    reason,
  });
  out(
    `${r.created ? 'reopened' : 'already running'} ${slug} | state=${r.state} pipeline=${r.pipelineRunId}`,
  );
} finally {
  await sql.end();
}
