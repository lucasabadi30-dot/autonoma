import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import { newId } from '@autonoma/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  advancePipeline,
  approveOpportunity,
  livePipelines,
  retryPipeline,
  type AdvanceDeps,
  type PipelineHooks,
} from './pipeline.js';
import type { RunRequest } from './runs.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

run('product pipeline (real Postgres)', () => {
  let db: TestDatabase;
  let launched: { request: RunRequest; key: string }[] = [];
  let other: { kind: string; key: string }[] = [];
  let crash = false;
  const hooks: PipelineHooks = {
    launch: async (request, key) => {
      if (crash) throw new Error('worker killed');
      launched.push({ request, key });
    },
    render: async (a) => void other.push({ kind: 'render', key: a.idempotencyKey }),
    rubric: async (a) => void other.push({ kind: 'rubric', key: a.idempotencyKey }),
    publish: async (a) => void other.push({ kind: 'publish', key: a.idempotencyKey }),
  };
  const deps = (): AdvanceDeps => ({
    sql: db.sql,
    hooks,
    pricing: { main_price_ars: 19900, bump_price_ars: 5000 },
  });
  const brandId = newId();
  /** The flow tests start with the brand already chosen (the brand step has its own tests). */
  const advance = async (id: string) => {
    await db.sql`update products set brand_id = ${brandId}
                 where brand_id is null and id = (select product_id from pipeline_runs where id = ${id})`;
    launched = [];
    other = [];
    return advancePipeline(deps(), id);
  };

  const opportunity = (key: string, niche: string | null = null) =>
    db.sql`insert into opportunities (id, key, niche_id, title, thesis_md, us_evidence, ar_evidence, proposed_format,
                                      scores, total_score, risk_flags, status, source_ids)
           values (${newId()}, ${key}, ${niche}, ${`Oportunidad ${key}`}, 'tesis', '{}', '{}', '{}', '{}', 72,
                   '{personal_finance}', 'scored', '{}')`;
  /** What the agents would leave behind: their agent_runs row with the pipeline tags. */
  const agentRun = (request: RunRequest, status: string) =>
    db.sql`insert into agent_runs (id, agent, runtime, trigger, input, status, started_at)
           values (${newId()}, ${request.agent}, 'managed', ${request.trigger},
                   ${db.sql.json(request.input as never)}, ${status}, now())`;
  const setSections = (productId: string, keys: string[], status: string, revision = 1) =>
    db.sql`update product_sections s set status = ${status}, revision = ${revision}, markdown = 'texto',
             check_markers = ${status === 'written' ? 1 : 0}
           from product_components c
           where c.id = s.component_id and c.product_id = ${productId} and s.section_key = any(${keys})`;
  const state = async (id: string) =>
    (
      await db.sql<{ state: string; status: string }[]>`
      select r.state, p.status from pipeline_runs r join products p on p.id = r.product_id where r.id = ${id}`
    )[0];

  let productId = '';
  let runId = '';
  const keys = ['ebook/c01-s01', 'ebook/c01-s02', 'ebook/c02-s01'];

  beforeAll(async () => {
    db = await createTestDatabase();
    const niche = newId();
    await db.sql`insert into niches (id, slug, name) values (${niche}, 'finanzas', 'Finanzas personales')`;
    await db.sql`insert into brands (id, slug, name, status, identity, legal_entity)
                 values (${brandId}, 'marca-test', 'Marca Test', 'active', '{}', '{}')`;
    await opportunity('presupuesto-familiar', niche);
    await opportunity('ahorro-hogar', niche);
    await opportunity('huerta-balcon');
  });
  afterAll(async () => {
    await db?.drop();
  });

  it('approves an opportunity once, within max_parallel_pipelines and one per niche', async () => {
    const approve = (key: string, max = 2) =>
      approveOpportunity(db.sql, {
        opportunityKey: key,
        decidedBy: 'owner',
        reason: 'Puntaje 72 con evidencia cruzada.',
        maxParallelPipelines: max,
      });
    const a = await approve('presupuesto-familiar');
    expect(a.created).toBe(true);
    expect(await approve('presupuesto-familiar')).toEqual({ ...a, created: false });
    await expect(approve('ahorro-hogar')).rejects.toThrow(/one pipeline per niche/);
    await expect(approve('huerta-balcon', 1)).rejects.toThrow(/max_parallel_pipelines 1/);
    const [p] = await db.sql<
      { risk_flags: string[]; status: string }[]
    >`select risk_flags, status from products where id = ${a.productId}`;
    expect(p).toEqual({ risk_flags: ['personal_finance'], status: 'planning' });
    const [d] = await db.sql<
      { n: number }[]
    >`select count(*)::int as n from decisions where kind = 'opportunity_approved'`;
    expect(d!.n).toBe(1);
    expect(await livePipelines(db.sql)).toEqual([a.pipelineRunId]);
    productId = a.productId;
    runId = a.pipelineRunId;
  });

  it('launches the architect, waits for it, and moves on once the outline exists', async () => {
    const r1 = await advance(runId);
    expect(r1.actions).toEqual(['launch']);
    expect(launched[0]!.request).toMatchObject({
      agent: 'product-architect',
      input: { product_id: productId, pipeline_run_id: runId },
    });
    await agentRun(launched[0]!.request, 'running');
    expect((await advance(runId)).actions).toEqual(['wait']);
    // The architect saves the outline (what product_set_outline writes).
    const ebook = newId();
    const bump = newId();
    await db.sql`update products set outline = '{}'::jsonb where id = ${productId}`;
    await db.sql`insert into product_components (id, product_id, kind, title, sort_order, spec, component_key, offer_role)
                 values (${ebook}, ${productId}, 'ebook', 'Presupuesto familiar', 0, '{}', 'ebook', 'main'),
                        (${bump}, ${productId}, 'spreadsheet', 'Planilla de gastos', 1, '{}', 'planilla', 'bump')`;
    for (const [i, k] of keys.entries())
      await db.sql`insert into product_sections (id, component_id, section_key, chapter_index, section_index, chapter_title, brief, target_words)
                   values (${newId()}, ${ebook}, ${k}, ${i < 2 ? 1 : 2}, ${i < 2 ? i + 1 : 1}, 'Capítulo', 'brief', 1200)`;
    await db.sql`update agent_runs set status = 'succeeded' where input->>'step' = 'outline'`;
    const r2 = await advance(runId);
    expect(r2.actions).toEqual(['transition:outline_ready', 'launch', 'launch']);
    expect(launched.map((l) => l.request.input!.section_keys)).toEqual([
      [keys[0], keys[1]],
      [keys[2]],
    ]);
    expect(await state(runId)).toEqual({ state: 'outline_ready', status: 'writing' });
  });

  it('resumes after the worker is killed in content_written, with the same idempotency keys', async () => {
    for (const l of launched) await agentRun(l.request, 'succeeded');
    await setSections(productId, keys, 'written');
    crash = true;
    await expect(advance(runId)).rejects.toThrow('worker killed');
    crash = false;
    // The transition committed before the crash; nothing ran for the fact-checker yet.
    expect(await state(runId)).toEqual({ state: 'content_written', status: 'fact_checking' });
    const first = await advance(runId);
    expect(first.actions).toEqual(['launch', 'launch']);
    const keysFirst = launched.map((l) => l.key);
    expect(launched.every((l) => l.request.agent === 'fact-checker')).toBe(true);
    // A second advance (cron) before the sessions register replays the same keys: Trigger.dev dedups.
    await advance(runId);
    expect(launched.map((l) => l.key)).toEqual(keysFirst);
    for (const l of launched) await agentRun(l.request, 'running');
    expect((await advance(runId)).actions).toEqual(['wait']);
  });

  it('loops compliance fixes through writer and fact-checker, then renders, rates and sets offers', async () => {
    await db.sql`update agent_runs set status = 'succeeded' where input->>'step' = 'fact_check'`;
    await setSections(productId, keys, 'fact_checked');
    expect((await advance(runId)).actions).toEqual(['transition:fact_checked', 'launch']);
    expect(launched[0]!.request).toMatchObject({
      agent: 'compliance-reviewer',
      input: { round: 1 },
    });
    await agentRun(launched[0]!.request, 'succeeded');
    const report = (verdict: string, round: number) => ({
      verdict,
      round,
      section_revisions: verdict === 'fix' ? { [keys[1]!]: 1 } : {},
      issues:
        verdict === 'fix'
          ? [
              {
                section_key: keys[1],
                severity: 'major',
                rule: 'dato sin fuente',
                fix: 'Quitar la cifra.',
              },
            ]
          : [],
    });
    await db.sql`update products set compliance_report = ${db.sql.json(report('fix', 1) as never)} where id = ${productId}`;
    await advance(runId);
    expect(launched[0]!.request).toMatchObject({
      agent: 'content-writer',
      input: { round: 1, section_keys: [keys[1]] },
    });
    await agentRun(launched[0]!.request, 'succeeded');
    await setSections(productId, [keys[1]!], 'written', 2);
    await advance(runId);
    expect(launched[0]!.request).toMatchObject({
      agent: 'fact-checker',
      input: { round: 1, section_keys: [keys[1]] },
    });
    await agentRun(launched[0]!.request, 'succeeded');
    await setSections(productId, [keys[1]!], 'fact_checked', 2);
    await advance(runId);
    expect(launched[0]!.request).toMatchObject({
      agent: 'compliance-reviewer',
      input: { round: 2 },
    });
    await agentRun(launched[0]!.request, 'succeeded');
    await db.sql`update products set compliance_report = ${db.sql.json(report('pass', 2) as never)} where id = ${productId}`;
    expect((await advance(runId)).actions).toEqual(['render']);
    expect(other).toEqual([{ kind: 'render', key: `pl-${runId}-render-a0` }]);
    await db.sql`update products set quality_report = '{"deterministic":{"passed":true,"attempts":1}}' where id = ${productId}`;
    expect((await advance(runId)).actions).toEqual(['transition:designed', 'rubric']);
    await db.sql`update products set quality_report = quality_report || '{"rubric":{"passed":true,"attempts":1,"cost_usd_micros":80000}}' where id = ${productId}`;
    await db.sql`update agent_runs set cost_usd_micros = 30000 where input->>'pipeline_run_id' = ${runId}`;
    expect((await advance(runId)).actions).toEqual([
      'transition:product_qa_passed',
      'offers',
      'transition:offer_set',
      'publish',
    ]);
    expect(await state(runId)).toEqual({ state: 'offer_set', status: 'ready' });
    const [cost] = await db.sql<{ c: { total_usd_micros: number; agent_sessions: number } }[]>`
      select quality_report->'cost' as c from products where id = ${productId}`;
    expect(cost!.c).toMatchObject({ total_usd_micros: 350_000, agent_sessions: 9 });
    const offers = await db.sql<{ kind: string; price_cents: bigint; n: number }[]>`
      select kind, price_cents, cardinality(includes) as n from offers where product_id = ${productId} order by kind desc`;
    expect(offers).toEqual([
      { kind: 'main', price_cents: 1990000n, n: 1 },
      { kind: 'bump', price_cents: 500000n, n: 1 },
    ]);
    // offer_set no longer counts against max_parallel_pipelines (pages come in later stages).
    expect(await livePipelines(db.sql)).toEqual([runId]);
  });

  it('fails after two broken writer sessions, with an alert and a decision for the CEO', async () => {
    const b = await approveOpportunity(db.sql, {
      opportunityKey: 'huerta-balcon',
      decidedBy: 'owner',
      reason: 'Prueba de fallas.',
      maxParallelPipelines: 2,
    });
    const comp = newId();
    await db.sql`update products set outline = '{}'::jsonb where id = ${b.productId}`;
    await db.sql`insert into product_components (id, product_id, kind, title, sort_order, spec, component_key, offer_role)
                 values (${comp}, ${b.productId}, 'ebook', 'Huerta', 0, '{}', 'ebook', 'main')`;
    await db.sql`insert into product_sections (id, component_id, section_key, chapter_index, section_index, chapter_title, brief, target_words)
                 values (${newId()}, ${comp}, 'ebook/c01-s01', 1, 1, 'Capítulo', 'brief', 900)`;
    await advance(b.pipelineRunId);
    await agentRun(launched[0]!.request, 'failed');
    await advance(b.pipelineRunId);
    expect(launched[0]!.key).toMatch(/-a1$/);
    await agentRun(launched[0]!.request, 'budget_reached');
    const r = await advance(b.pipelineRunId);
    expect(r.actions).toEqual(['fail']);
    expect(await state(b.pipelineRunId)).toEqual({ state: 'failed', status: 'failed' });
    const [al] = await db.sql<
      { n: number }[]
    >`select count(*)::int as n from alerts where code = 'pipeline_failed'`;
    const [de] = await db.sql<
      { n: number }[]
    >`select count(*)::int as n from decisions where kind = 'pipeline_failed'`;
    expect([al!.n, de!.n]).toEqual([1, 1]);
    expect((await advance(b.pipelineRunId)).actions).toEqual(['idle']);

    const [slug] = await db.sql<
      { slug: string }[]
    >`select slug from products where id = ${b.productId}`;
    await db.sql`update products set compliance_report = '{"verdict":"fix","round":2}'::jsonb,
                 quality_report = '{"deterministic":{"passed":false,"attempts":1},"cost":{"total_usd_micros":5}}'::jsonb
                 where id = ${b.productId}`;
    const re = await retryPipeline(db.sql, {
      productSlug: slug!.slug,
      decidedBy: 'owner',
      reason: 'Reintento después de corregir el proceso.',
    });
    expect(re).toMatchObject({ created: true, state: 'outline_ready' });
    expect(await state(re.pipelineRunId)).toEqual({ state: 'outline_ready', status: 'writing' });
    const [cr] = await db.sql<{ round: number }[]>`
      select (compliance_report->>'round')::int as round from products where id = ${b.productId}`;
    expect(cr!.round).toBe(0);
    const [qr] = await db.sql<{ q: Record<string, unknown> }[]>`
      select quality_report as q from products where id = ${b.productId}`;
    expect(Object.keys(qr!.q)).toEqual(['cost']);
    const again = await retryPipeline(db.sql, {
      productSlug: slug!.slug,
      decidedBy: 'owner',
      reason: 'Reintento repetido, no duplica.',
    });
    expect(again).toMatchObject({ created: false, pipelineRunId: re.pipelineRunId });
    await db.sql`update pipeline_runs set finished_at = now(), state = 'retired' where id = ${re.pipelineRunId}`;
  });

  it('marks sections without [[CHECK]] as verified without a fact-checker session', async () => {
    await opportunity('cocina-rapida');
    const c = await approveOpportunity(db.sql, {
      opportunityKey: 'cocina-rapida',
      decidedBy: 'owner',
      reason: 'Prueba de autoverificación.',
      maxParallelPipelines: 2,
    });
    const comp = newId();
    await db.sql`update products set outline = '{}'::jsonb where id = ${c.productId}`;
    await db.sql`update pipeline_runs set state = 'content_written' where id = ${c.pipelineRunId}`;
    await db.sql`insert into product_components (id, product_id, kind, title, sort_order, spec, component_key, offer_role)
                 values (${comp}, ${c.productId}, 'ebook', 'Cocina', 0, '{}', 'ebook', 'main')`;
    await db.sql`insert into product_sections (id, component_id, section_key, chapter_index, section_index, chapter_title,
                                               brief, target_words, markdown, status, revision, check_markers)
                 values (${newId()}, ${comp}, 'ebook/c01-s01', 1, 1, 'Capítulo', 'brief', 900, 'texto', 'written', 1, 0)`;
    const r = await advance(c.pipelineRunId);
    expect(r.actions).toEqual(['autoverify', 'transition:fact_checked', 'launch']);
    expect(launched[0]!.request.agent).toBe('compliance-reviewer');
    const [sec] = await db.sql<{ status: string; auto: boolean }[]>`
      select status, (fact_report->>'auto')::boolean as auto from product_sections where component_id = ${comp}`;
    expect(sec).toEqual({ status: 'fact_checked', auto: true });
  });
});
