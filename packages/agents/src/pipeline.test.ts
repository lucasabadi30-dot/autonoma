import { describe, expect, it } from 'vitest';
import {
  batchSections,
  DEFAULT_PLAN_OPTIONS,
  planPipeline,
  type PipelineFacts,
  type SectionFact,
} from './pipeline.js';

const sec = (key: string, status: SectionFact['status'] = 'pending', targetWords = 900) => ({
  key,
  status,
  targetWords,
  revision: status === 'pending' ? 0 : 1,
});

const facts = (p: Partial<PipelineFacts>): PipelineFacts => ({
  runId: 'run-1',
  productId: 'prod-1',
  state: 'approved',
  hasOutline: false,
  hasBrand: true,
  sections: [],
  runs: [],
  compliance: null,
  render: { passed: null, attempts: 0 },
  rubric: { passed: null, attempts: 0 },
  offers: 0,
  ...p,
});

describe('product pipeline planner (§9.1)', () => {
  it('batches sections in outline order up to the words per session', () => {
    const b = batchSections(
      [sec('ebook/c02-s01'), sec('ebook/c01-s01'), sec('ebook/c01-s02', 'pending', 1700)],
      2500,
    );
    expect(b.map((x) => x.map((s) => s.key))).toEqual([
      ['ebook/c01-s01'],
      ['ebook/c01-s02'],
      ['ebook/c02-s01'],
    ]);
    // A section longer than the limit still gets its own session.
    expect(batchSections([sec('a', 'pending', 2500), sec('b', 'pending', 300)], 2500)).toHaveLength(
      2,
    );
  });

  it('launches the architect once, waits while it runs, fails after two failures', () => {
    const [a] = planPipeline(facts({}));
    expect(a).toMatchObject({
      kind: 'launch',
      idempotencyKey: 'pl-run-1-outline-r0-a0',
      request: { agent: 'product-architect', input: { step: 'outline', round: 0 } },
    });
    const run = (status: string) => ({
      status,
      step: 'outline' as const,
      round: 0,
      sectionKeys: [],
    });
    expect(planPipeline(facts({ runs: [run('running')] }))[0]!.kind).toBe('wait');
    expect(planPipeline(facts({ runs: [run('failed')] }))[0]).toMatchObject({
      kind: 'launch',
      idempotencyKey: 'pl-run-1-outline-r0-a1',
    });
    expect(planPipeline(facts({ runs: [run('failed'), run('succeeded')] }))[0]!.kind).toBe('fail');
  });

  it('runs at most two writer sessions on disjoint sections', () => {
    const sections = ['c01-s01', 'c01-s02', 'c02-s01', 'c02-s02'].map((k) =>
      sec(`ebook/${k}`, 'pending', 1200),
    );
    const plan = planPipeline(facts({ state: 'outline_ready', hasOutline: true, sections }));
    expect(plan.map((a) => (a.kind === 'launch' ? a.request.input!.section_keys : a.kind))).toEqual(
      [
        ['ebook/c01-s01', 'ebook/c01-s02'],
        ['ebook/c02-s01', 'ebook/c02-s02'],
      ],
    );
    const busy = planPipeline(
      facts({
        state: 'outline_ready',
        sections,
        runs: [
          {
            status: 'running',
            step: 'write',
            round: 0,
            sectionKeys: ['ebook/c01-s01', 'ebook/c01-s02'],
          },
        ],
      }),
    );
    expect(busy).toHaveLength(1);
    expect(busy[0]).toMatchObject({
      request: { input: { section_keys: ['ebook/c02-s01', 'ebook/c02-s02'] } },
    });
  });

  it('sends compliance fixes back to the writer, then fails after three rounds', () => {
    const sections = [sec('ebook/c01-s01', 'fact_checked'), sec('ebook/c01-s02', 'fact_checked')];
    const fix = {
      verdict: 'fix' as const,
      round: 1,
      sectionRevisions: { 'ebook/c01-s02': 1 },
      issues: [
        {
          section_key: 'ebook/c01-s02',
          severity: 'major',
          rule: 'dato sin fuente',
          fix: 'Quitar la cifra.',
        },
      ],
    };
    const [a] = planPipeline(facts({ state: 'fact_checked', sections, compliance: fix }));
    expect(a).toMatchObject({
      kind: 'launch',
      request: {
        agent: 'content-writer',
        input: { step: 'write', round: 1, section_keys: ['ebook/c01-s02'] },
      },
    });
    if (a?.kind === 'launch') expect(a.request.message).toMatch(/Quitar la cifra/);
    // Fixed (revision moved on) and re-verified → second review.
    const fixed = [sections[0]!, { ...sec('ebook/c01-s02', 'fact_checked'), revision: 2 }];
    expect(
      planPipeline(facts({ state: 'fact_checked', sections: fixed, compliance: fix }))[0],
    ).toMatchObject({
      request: { agent: 'compliance-reviewer', input: { round: 2 } },
    });
    expect(
      planPipeline(
        facts({ state: 'fact_checked', sections: fixed, compliance: { ...fix, round: 2 } }),
      )[0],
    ).toMatchObject({ request: { agent: 'compliance-reviewer', input: { round: 3 } } });
    expect(
      planPipeline(
        facts({ state: 'fact_checked', sections: fixed, compliance: { ...fix, round: 3 } }),
      )[0],
    ).toMatchObject({ kind: 'fail' });
    expect(
      planPipeline(
        facts({ state: 'fact_checked', sections, compliance: { ...fix, verdict: 'block' } }),
      )[0],
    ).toMatchObject({ kind: 'fail', reason: 'compliance blocked the product' });
  });

  it('renders after a pass, then rubric, then offers', () => {
    const pass = { verdict: 'pass' as const, round: 1, sectionRevisions: {}, issues: [] };
    expect(planPipeline(facts({ state: 'fact_checked', compliance: pass }))[0]).toEqual({
      kind: 'render',
      idempotencyKey: 'pl-run-1-render-a0',
    });
    expect(
      planPipeline(
        facts({
          state: 'fact_checked',
          compliance: pass,
          render: { passed: false, attempts: 1, reason: 'blank pages' },
        }),
      )[0],
    ).toMatchObject({ kind: 'fail', reason: /blank pages/ });
    expect(planPipeline(facts({ state: 'designed' }))[0]!.kind).toBe('rubric');
    expect(planPipeline(facts({ state: 'product_qa_passed' }))[0]!.kind).toBe('offers');
    expect(planPipeline(facts({ state: 'product_qa_passed', offers: 2 }))[0]).toEqual({
      kind: 'transition',
      to: 'offer_set',
    });
    expect(planPipeline(facts({ state: 'page_published' }))[0]!.kind).toBe('idle');
  });

  it('skips the fact-checker for sections without [[CHECK]] markers', () => {
    const sections = [
      { ...sec('ebook/c01-s01', 'written'), checkMarkers: 0 },
      { ...sec('ebook/c01-s02', 'written'), checkMarkers: 3 },
    ];
    expect(planPipeline(facts({ state: 'content_written', sections }))).toEqual([
      { kind: 'autoverify', sectionKeys: ['ebook/c01-s01'] },
    ]);
    const [a] = planPipeline(facts({ state: 'content_written', sections: [sections[1]!] }));
    expect(a).toMatchObject({ request: { agent: 'fact-checker' } });
  });

  it('publishes the finished product in Shopify, retries, and fails after the attempts', () => {
    const at = (listing?: { passed: boolean | null; attempts: number }) =>
      planPipeline(facts({ state: 'offer_set', offers: 2, ...(listing ? { listing } : {}) }));
    expect(at()).toEqual([{ kind: 'publish', idempotencyKey: 'pl-run-1-publish-a0' }]);
    expect(at({ passed: false, attempts: 1 })[0]).toMatchObject({ kind: 'publish' });
    expect(at({ passed: false, attempts: 3 })[0]).toMatchObject({ kind: 'fail' });
    expect(at({ passed: true, attempts: 1 })).toEqual([
      { kind: 'transition', to: 'page_published' },
    ]);
  });

  it('assigns the house brand in code when the store has a single brand', () => {
    const one = { ...DEFAULT_PLAN_OPTIONS, maxActiveBrands: 1 };
    const f = facts({ hasBrand: false, houseBrandId: 'b-house' });
    expect(planPipeline(f, one)).toEqual([{ kind: 'assign_brand', brandId: 'b-house' }]);
    expect(planPipeline(f)[0]).toMatchObject({ kind: 'launch' });
  });

  it('runs the brand-designer in parallel with the content and holds the render for it', () => {
    const noBrand = { hasBrand: false };
    const first = planPipeline(facts({ ...noBrand }));
    expect(first.map((a) => (a.kind === 'launch' ? a.request.agent : a.kind))).toEqual([
      'brand-designer',
      'product-architect',
    ]);
    const brandRun = {
      status: 'running',
      step: 'brand' as const,
      round: 0,
      sectionKeys: [],
    };
    const writing = planPipeline(
      facts({
        ...noBrand,
        state: 'outline_ready',
        hasOutline: true,
        sections: [sec('ebook/c01-s01')],
        runs: [brandRun],
      }),
    );
    expect(writing.map((a) => (a.kind === 'launch' ? a.request.agent : a.kind))).toEqual([
      'content-writer',
    ]);
    const ready = facts({
      ...noBrand,
      state: 'fact_checked',
      hasOutline: true,
      sections: [sec('ebook/c01-s01', 'fact_checked')],
      compliance: { verdict: 'pass', round: 1, issues: [], sectionRevisions: {} },
      runs: [brandRun],
    });
    expect(planPipeline(ready)).toEqual([{ kind: 'wait', reason: 'waiting for the brand' }]);
    expect(planPipeline({ ...ready, hasBrand: true }).map((a) => a.kind)).toEqual(['render']);
    const broken = { status: 'failed', step: 'brand' as const, round: 0, sectionKeys: [] };
    expect(planPipeline({ ...ready, runs: [broken, broken] })[0]).toMatchObject({ kind: 'fail' });
  });
});
