import { createSql } from '@autonoma/db';
import { resolveColumnKeys, SheetSpec } from '@autonoma/product-spec';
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
  // Formulas that name columns by key are stored as cell references, which any renderer computes.
  const sheets = await sql<{ id: string; spec: unknown }[]>`
    select c.id, c.spec from product_components c join products p on p.id = c.product_id
     where p.slug = ${slug} and c.kind = 'spreadsheet'`;
  for (const c of sheets) {
    const parsed = SheetSpec.safeParse(c.spec);
    if (!parsed.success) {
      out(`sheet ${c.id} | spec does not parse: ${parsed.error.issues[0]?.message ?? '?'}`);
      continue;
    }
    let changed = 0;
    for (const t of parsed.data.tables) {
      const keys = t.columns.map((col) => col.key);
      for (const col of t.columns) {
        if (!col.formula) continue;
        const resolved = resolveColumnKeys(col.formula, keys);
        if (resolved !== col.formula) {
          col.formula = resolved;
          changed++;
        }
      }
    }
    if (changed) {
      await sql`update product_components set spec = ${sql.json({ ...(c.spec as object), tables: parsed.data.tables } as never)}, updated_at = now()
                 where id = ${c.id}`;
      out(`sheet ${c.id} | ${changed} formulas now use cell references`);
    }
  }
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
