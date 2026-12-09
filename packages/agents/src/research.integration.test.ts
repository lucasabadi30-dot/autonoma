import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import { newId } from '@autonoma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { analysisRequest, linkResearchRuns, pendingAnalyses } from './research.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

run('research follow-ups (real Postgres)', () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => {
    await db?.drop();
  });

  const researchRun = (ref: string, market: 'US' | 'AR', status = 'completed', ago = '1 hour') =>
    db.sql`insert into research_runs (id, kind, market, status, run_ref, agent, started_at, finished_at)
           values (${newId()}, 'trend_scan', ${market}, ${status}, ${ref}, 'market-researcher',
                   now() - interval '3 hours', now() - ${ago}::interval)`;
  const analystRun = (ref: string, status: string) =>
    db.sql`insert into agent_runs (id, agent, runtime, trigger, input, status, started_at)
           values (${newId()}, 'opportunity-analyst', 'managed', 'event:research_run_finished',
                   ${db.sql.json({ research_run_ref: ref } as never)}, ${status}, now())`;

  it('asks for one analysis per completed AR run, with the latest earlier US run', async () => {
    await researchRun('us-20261210-trend-scan-aaaaaa', 'US', 'completed', '3 hours');
    await researchRun('ar-20261210-niche-deep-dive-bbbbbb', 'AR');
    await researchRun('ar-20261210-niche-deep-dive-cccccc', 'AR', 'running');
    await researchRun('ar-20261201-niche-deep-dive-dddddd', 'AR', 'completed', '9 days');
    const pending = await pendingAnalyses(db.sql);
    expect(pending).toEqual([
      {
        arRunRef: 'ar-20261210-niche-deep-dive-bbbbbb',
        usRunRef: 'us-20261210-trend-scan-aaaaaa',
        attempt: 0,
      },
    ]);
    expect(analysisRequest(pending[0]!)).toMatchObject({
      agent: 'opportunity-analyst',
      trigger: 'event:research_run_finished',
      input: { research_run_ref: 'ar-20261210-niche-deep-dive-bbbbbb' },
    });
  });

  it('stops once an analysis is running or done, and retries a failed one only once', async () => {
    const ref = 'ar-20261210-niche-deep-dive-bbbbbb';
    await analystRun(ref, 'failed');
    expect((await pendingAnalyses(db.sql)).map((p) => p.attempt)).toEqual([1]);
    await analystRun(ref, 'failed');
    expect(await pendingAnalyses(db.sql)).toEqual([]);
    await db.sql`delete from agent_runs`;
    await analystRun(ref, 'running');
    expect(await pendingAnalyses(db.sql)).toEqual([]);
  });

  it('links research runs to the researcher session and cost', async () => {
    await db.sql`insert into agent_runs (id, agent, runtime, session_id, trigger, input, output, output_valid,
                                         status, cost_usd_micros, started_at)
                 values (${newId()}, 'market-researcher', 'managed', 'sesn_x', 'deployment', '{}',
                         ${db.sql.json({ run_ref: 'us-20261210-trend-scan-aaaaaa' } as never)}, true,
                         'succeeded', 1234567, now())`;
    expect(await linkResearchRuns(db.sql)).toBe(1);
    expect(await linkResearchRuns(db.sql)).toBe(0);
    const [r] = await db.sql`select agent_session_id, cost_usd_micros from research_runs
                             where run_ref = 'us-20261210-trend-scan-aaaaaa'`;
    expect(r).toEqual({ agent_session_id: 'sesn_x', cost_usd_micros: 1_234_567n });
  });
});
