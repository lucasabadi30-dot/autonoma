import type { Sql, TransactionSql } from 'postgres';
import { newId } from '@autonoma/shared';
import type { RunRequest } from './runs.js';

type Db = Sql | TransactionSql;

/**
 * Etapa 4 product factory (§9.1 up to offer_set, ADR-0010). The pipeline state is derived from
 * the database on every step: sections, agent runs tagged with the pipeline, the compliance and
 * quality reports and offers. A worker killed at any point resumes by planning again; launches
 * carry idempotency keys so a replayed plan never starts a second session for the same work.
 */
export const FACTORY_STATES = [
  'approved',
  'outline_ready',
  'content_written',
  'fact_checked',
  'designed',
  'product_qa_passed',
  'offer_set',
  'page_published',
] as const;
export type FactoryState = (typeof FACTORY_STATES)[number];

/** products.status while the pipeline is in each state. */
export const PRODUCT_STATUS: Record<FactoryState, string> = {
  approved: 'planning',
  outline_ready: 'writing',
  content_written: 'fact_checking',
  fact_checked: 'qa',
  designed: 'qa',
  product_qa_passed: 'qa',
  offer_set: 'ready',
  page_published: 'live',
};

export const PIPELINE_STEPS = ['brand', 'outline', 'write', 'fact_check', 'compliance'] as const;
export type PipelineStep = (typeof PIPELINE_STEPS)[number];

const STEP_AGENT: Record<PipelineStep, string> = {
  brand: 'brand-designer',
  outline: 'product-architect',
  write: 'content-writer',
  fact_check: 'fact-checker',
  compliance: 'compliance-reviewer',
};

export interface SectionFact {
  key: string;
  status: 'pending' | 'written' | 'fact_checked';
  targetWords: number;
  revision: number;
  /** [[CHECK]] markers left by the writer (0: nothing for the fact-checker to verify). */
  checkMarkers?: number;
}

export interface StepRunFact {
  status: string;
  step: PipelineStep;
  round: number;
  sectionKeys: string[];
}

export interface ComplianceIssueFact {
  section_key?: string;
  severity: string;
  rule: string;
  fix: string;
  quote?: string;
}

export interface ComplianceFact {
  verdict: 'pass' | 'fix' | 'block';
  round: number;
  sectionRevisions: Record<string, number>;
  issues: ComplianceIssueFact[];
}

export interface CheckFact {
  passed: boolean | null;
  attempts: number;
  reason?: string;
}

export interface PipelineFacts {
  runId: string;
  productId: string;
  state: string;
  hasOutline: boolean;
  /** products.brand_id is set (reused or created brand, §13). */
  hasBrand: boolean;
  /** The oldest active brand: with a single-brand catalog it is assigned without an agent. */
  houseBrandId?: string | null;
  sections: SectionFact[];
  runs: StepRunFact[];
  compliance: ComplianceFact | null;
  /** Render + deterministic QA (quality_report.deterministic). */
  render: CheckFact;
  /** LLM rubric (quality_report.rubric). */
  rubric: CheckFact;
  /** Shopify listing (quality_report.listing, ADR-0012). */
  listing?: CheckFact;
  offers: number;
}

export interface PlanOptions {
  maxSessionWords: number;
  maxParallelSessions: number;
  /** Sessions per step, round and section before the pipeline fails (spend is bounded). */
  maxAttempts: number;
  /** Compliance reviews (the first plus fix rounds). */
  maxComplianceRounds: number;
  /** §13.1 cap; 1 = single-brand store (ADR-0012): the house brand is assigned in code. */
  maxActiveBrands?: number;
}

export const DEFAULT_PLAN_OPTIONS: PlanOptions = {
  maxSessionWords: 2500,
  maxParallelSessions: 2,
  maxAttempts: 2,
  maxComplianceRounds: 3,
};

export type PipelineAction =
  | { kind: 'launch'; request: RunRequest; idempotencyKey: string }
  | { kind: 'transition'; to: FactoryState }
  | { kind: 'render'; idempotencyKey: string }
  | { kind: 'rubric'; idempotencyKey: string }
  | { kind: 'publish'; idempotencyKey: string }
  | { kind: 'offers' }
  | { kind: 'assign_brand'; brandId: string }
  | { kind: 'autoverify'; sectionKeys: string[] }
  | { kind: 'fail'; reason: string }
  | { kind: 'wait'; reason: string }
  | { kind: 'idle' };

/** agent_runs statuses of a session that may still do work. */
const LIVE_STATUSES = ['running', 'requires_action'];

const safeKey = (s: string): string => s.replace(/[^a-zA-Z0-9-]/g, '.');

/** Group sections (in outline order) into sessions of at most maxWords target words. */
export function batchSections(sections: SectionFact[], maxWords: number): SectionFact[][] {
  const out: SectionFact[][] = [];
  let cur: SectionFact[] = [];
  let words = 0;
  for (const s of [...sections].sort((a, b) => a.key.localeCompare(b.key))) {
    if (cur.length && words + s.targetWords > maxWords) {
      out.push(cur);
      cur = [];
      words = 0;
    }
    cur.push(s);
    words += s.targetWords;
  }
  if (cur.length) out.push(cur);
  return out;
}

function issuesText(c: ComplianceFact, keys: string[]): string {
  return c.issues
    .filter((i) => i.section_key && keys.includes(i.section_key))
    .map(
      (i) =>
        `- ${i.section_key} (${i.severity}, ${i.rule})${i.quote ? `: «${i.quote}»` : ''} → ${i.fix}`,
    )
    .join('\n');
}

function message(
  step: PipelineStep,
  f: PipelineFacts,
  round: number,
  keys: string[],
  words: number,
  c: ComplianceFact | null,
): string {
  const pid = `product_id ${f.productId}`;
  switch (step) {
    case 'brand':
      return `Decidí la marca del producto aprobado (${pid}): reutilizá una marca activa o proponé una nueva según la regla 13.1, con brand_get y brand_propose.`;
    case 'outline':
      return `Diseñá el paquete del producto aprobado (${pid}): índice, componentes y bono del checkout.`;
    case 'write':
      return round === 0
        ? `Redactá estas secciones del producto (${pid}), en orden: ${keys.join(', ')}. Objetivo total: ~${words} palabras.`
        : `Corregí estas secciones del producto (${pid}) según la revisión de cumplimiento (ronda ${round}) y volvé a guardarlas con product_write_section:\n${issuesText(c!, keys)}`;
    case 'fact_check':
      return `Verificá las afirmaciones marcadas en estas secciones del producto (${pid}): ${keys.join(', ')}.`;
    case 'compliance':
      return `Revisá el producto completo (${pid}) antes de la venta. Ronda de revisión ${round}.`;
  }
}

/**
 * Decide what the pipeline needs next, from facts only (no I/O). Several launches can come back
 * at once (parallel writer or fact-checker sessions on disjoint sections).
 */
/** States in which the brand-designer runs (until the product is rendered). */
const BRAND_STATES = ['approved', 'outline_ready', 'content_written', 'fact_checked'];

export function planPipeline(
  f: PipelineFacts,
  o: PlanOptions = DEFAULT_PLAN_OPTIONS,
): PipelineAction[] {
  const live = (step: PipelineStep) =>
    f.runs.filter((r) => LIVE_STATUSES.includes(r.status) && r.step === step);
  const attempts = (step: PipelineStep, round: number, key?: string) =>
    f.runs.filter(
      (r) =>
        !LIVE_STATUSES.includes(r.status) &&
        r.step === step &&
        r.round === round &&
        (key === undefined || r.sectionKeys.includes(key)),
    ).length;
  const launch = (
    step: PipelineStep,
    round: number,
    batch: SectionFact[],
    attempt: number,
  ): PipelineAction => {
    const keys = batch.map((s) => s.key);
    const words = batch.reduce((n, s) => n + s.targetWords, 0);
    const first = keys[0] ? `-${safeKey(keys[0])}` : '';
    return {
      kind: 'launch',
      idempotencyKey: `pl-${f.runId}-${step}-r${round}${first}-a${attempt}`,
      request: {
        agent: STEP_AGENT[step],
        trigger: `event:pipeline_${step}`,
        message: message(step, f, round, keys, words, f.compliance),
        input: {
          product_id: f.productId,
          pipeline_run_id: f.runId,
          step,
          round,
          ...(keys.length ? { section_keys: keys } : {}),
        },
      },
    };
  };
  const single = (step: PipelineStep, round: number): PipelineAction[] => {
    if (live(step).length) return [{ kind: 'wait', reason: `${step} session running` }];
    const n = attempts(step, round);
    if (n >= o.maxAttempts)
      return [{ kind: 'fail', reason: `${step} (round ${round}) failed ${n} times` }];
    return [launch(step, round, [], n)];
  };
  const batches = (
    step: PipelineStep,
    round: number,
    sections: SectionFact[],
  ): PipelineAction[] => {
    const running = live(step);
    const inFlight = new Set(
      running.filter((r) => r.round === round).flatMap((r) => r.sectionKeys),
    );
    const todo = sections.filter((s) => !inFlight.has(s.key));
    if (!todo.length) return [{ kind: 'wait', reason: `${step} sessions running` }];
    for (const s of todo) {
      const n = attempts(step, round, s.key);
      if (n >= o.maxAttempts)
        return [
          { kind: 'fail', reason: `${step} (round ${round}) failed ${n} times for ${s.key}` },
        ];
    }
    const slots = o.maxParallelSessions - running.length;
    if (slots <= 0) return [{ kind: 'wait', reason: `${step}: no free session slot` }];
    return batchSections(todo, o.maxSessionWords)
      .slice(0, slots)
      .map((b) => launch(step, round, b, Math.max(...b.map((s) => attempts(step, round, s.key)))));
  };
  const withStatus = (st: SectionFact['status']) => f.sections.filter((s) => s.status === st);

  const byState = (): PipelineAction[] => {
    switch (f.state) {
      case 'approved':
        if (f.hasOutline && f.sections.length) return [{ kind: 'transition', to: 'outline_ready' }];
        return single('outline', 0);
      case 'outline_ready': {
        const pending = withStatus('pending');
        if (!pending.length) return [{ kind: 'transition', to: 'content_written' }];
        return batches('write', 0, pending);
      }
      case 'content_written': {
        const pending = withStatus('pending');
        if (pending.length) return batches('write', 0, pending);
        const written = withStatus('written');
        if (!written.length) return [{ kind: 'transition', to: 'fact_checked' }];
        const unmarked = written.filter((s) => s.checkMarkers === 0);
        if (unmarked.length)
          return [{ kind: 'autoverify', sectionKeys: unmarked.map((s) => s.key) }];
        return batches('fact_check', 0, written);
      }
      case 'fact_checked': {
        const c = f.compliance;
        if (c?.verdict === 'block')
          return [{ kind: 'fail', reason: 'compliance blocked the product' }];
        if (c?.verdict === 'pass') {
          if (f.render.passed === true) return [{ kind: 'transition', to: 'designed' }];
          if (f.render.passed === false)
            return [{ kind: 'fail', reason: `deterministic QA failed: ${f.render.reason ?? ''}` }];
          if (f.render.attempts >= o.maxAttempts)
            return [{ kind: 'fail', reason: `render failed ${f.render.attempts} times` }];
          return [{ kind: 'render', idempotencyKey: `pl-${f.runId}-render-a${f.render.attempts}` }];
        }
        const round = c?.round ?? 0;
        if (c?.verdict === 'fix') {
          if (round >= o.maxComplianceRounds)
            return [
              { kind: 'fail', reason: `compliance still asks for fixes after ${round} rounds` },
            ];
          const toFix = f.sections.filter(
            (s) => s.key in c.sectionRevisions && s.revision <= c.sectionRevisions[s.key]!,
          );
          if (toFix.length) return batches('write', round, toFix);
        }
        const pending = withStatus('pending');
        if (pending.length) return batches('write', round, pending);
        const written = withStatus('written');
        const unmarked = written.filter((s) => s.checkMarkers === 0);
        if (unmarked.length)
          return [{ kind: 'autoverify', sectionKeys: unmarked.map((s) => s.key) }];
        if (written.length) return batches('fact_check', round, written);
        return single('compliance', round + 1);
      }
      case 'designed':
        if (f.rubric.passed === true) return [{ kind: 'transition', to: 'product_qa_passed' }];
        if (f.rubric.passed === false)
          return [{ kind: 'fail', reason: `quality rubric failed: ${f.rubric.reason ?? ''}` }];
        if (f.rubric.attempts >= o.maxAttempts)
          return [{ kind: 'fail', reason: `rubric failed ${f.rubric.attempts} times` }];
        return [{ kind: 'rubric', idempotencyKey: `pl-${f.runId}-rubric-a${f.rubric.attempts}` }];
      case 'product_qa_passed':
        if (f.offers > 0) return [{ kind: 'transition', to: 'offer_set' }];
        return [{ kind: 'offers' }];
      case 'offer_set': {
        const l = f.listing ?? { passed: null, attempts: 0 };
        if (l.passed === true) return [{ kind: 'transition', to: 'page_published' }];
        if (l.attempts >= o.maxAttempts + 1)
          return [
            {
              kind: 'fail',
              reason: `Shopify listing failed ${l.attempts} times: ${l.reason ?? ''}`,
            },
          ];
        return [{ kind: 'publish', idempotencyKey: `pl-${f.runId}-publish-a${l.attempts}` }];
      }
      default:
        return [{ kind: 'idle' }];
    }
  };

  // The brand (§13) is decided in parallel with the content; rendering waits for it because
  // the PDFs use the brand's name and colors.
  if (f.hasBrand || !BRAND_STATES.includes(f.state)) return byState();
  if (o.maxActiveBrands === 1 && f.houseBrandId)
    return [{ kind: 'assign_brand', brandId: f.houseBrandId }];
  const brand = single('brand', 0);
  if (brand[0]?.kind === 'fail') return brand;
  const rest = byState().filter((a) => a.kind !== 'render');
  return [
    ...brand.filter((a) => a.kind === 'launch'),
    ...(rest.length ? rest : [{ kind: 'wait' as const, reason: 'waiting for the brand' }]),
  ];
}

interface CheckJson {
  passed?: boolean;
  attempts?: number;
  reason?: string;
}

function checkFact(j: CheckJson | null | undefined): CheckFact {
  return {
    passed: typeof j?.passed === 'boolean' ? j.passed : null,
    attempts: j?.attempts ?? 0,
    ...(j?.reason ? { reason: j.reason } : {}),
  };
}

/** Read everything the planner needs for one pipeline run. */
export async function loadPipelineFacts(sql: Db, runId: string): Promise<PipelineFacts | null> {
  const [run] = await sql<
    {
      product_id: string;
      state: string;
      has_outline: boolean;
      has_brand: boolean;
      house_brand_id: string | null;
      compliance: {
        verdict: ComplianceFact['verdict'];
        round: number;
        section_revisions?: Record<string, number>;
        issues: ComplianceIssueFact[];
      } | null;
      quality: { deterministic?: CheckJson; rubric?: CheckJson; listing?: CheckJson } | null;
      offers: number;
    }[]
  >`
    select r.product_id, r.state, p.outline is not null as has_outline,
           p.brand_id is not null as has_brand,
           (select b.id from brands b where b.status in ('draft','pending_owner_assets','active')
             order by b.created_at limit 1) as house_brand_id,
           p.compliance_report as compliance, p.quality_report as quality,
           (select count(*)::int from offers o where o.product_id = p.id) as offers
    from pipeline_runs r join products p on p.id = r.product_id
    where r.id = ${runId}`;
  if (!run) return null;
  const sections = await sql<
    {
      key: string;
      status: SectionFact['status'];
      target_words: number;
      revision: number;
      check_markers: number;
    }[]
  >`
    select s.section_key as key, s.status, s.target_words, s.revision, s.check_markers
    from product_sections s join product_components c on c.id = s.component_id
    where c.product_id = ${run.product_id}
    order by s.section_key`;
  const runs = await sql<{ status: string; input: Record<string, unknown> }[]>`
    select status, input from agent_runs where input->>'pipeline_run_id' = ${runId}`;
  return {
    runId,
    productId: run.product_id,
    state: run.state,
    hasOutline: run.has_outline,
    hasBrand: run.has_brand,
    houseBrandId: run.house_brand_id,
    sections: sections.map((s) => ({
      key: s.key,
      status: s.status,
      targetWords: s.target_words,
      revision: s.revision,
      checkMarkers: s.check_markers,
    })),
    runs: runs.flatMap((r) => {
      const step = r.input.step as PipelineStep;
      if (!PIPELINE_STEPS.includes(step)) return [];
      return [
        {
          status: r.status,
          step,
          round: Number(r.input.round ?? 0),
          sectionKeys: Array.isArray(r.input.section_keys)
            ? (r.input.section_keys as string[])
            : [],
        },
      ];
    }),
    compliance: run.compliance
      ? {
          verdict: run.compliance.verdict,
          round: run.compliance.round,
          sectionRevisions: run.compliance.section_revisions ?? {},
          issues: run.compliance.issues ?? [],
        }
      : null,
    render: checkFact(run.quality?.deterministic),
    rubric: checkFact(run.quality?.rubric),
    listing: checkFact(run.quality?.listing),
    offers: run.offers,
  };
}

export interface PricingDefaults {
  main_price_ars: number;
  bump_price_ars: number;
}

/** §12.6 offers: main (the pack) and the checkout bump, at the configured default prices. */
export async function createDefaultOffers(
  sql: Db,
  productId: string,
  pricing: PricingDefaults,
): Promise<number> {
  const comps = await sql<{ id: string; offer_role: string | null; title: string }[]>`
    select id, offer_role, title from product_components where product_id = ${productId} order by sort_order`;
  const main = comps.filter((c) => c.offer_role === 'main').map((c) => c.id);
  const bump = comps.filter((c) => c.offer_role === 'bump');
  if (!main.length || bump.length !== 1)
    throw new Error(`product ${productId} needs main components and exactly one bump`);
  const [p] = await sql<{ name: string }[]>`select name from products where id = ${productId}`;
  await sql`
    insert into offers (id, product_id, name, kind, price_cents, currency, includes) values
      (${newId()}, ${productId}, ${p!.name}, 'main', ${BigInt(pricing.main_price_ars) * 100n}, 'ARS', ${main}),
      (${newId()}, ${productId}, ${bump[0]!.title}, 'bump', ${BigInt(pricing.bump_price_ars) * 100n}, 'ARS', ${[bump[0]!.id]})`;
  return 2;
}

/**
 * Etapa 4 criterion "costo por producto registrado": agent sessions tagged with the pipeline
 * plus the rubric call, in USD micros (ARS conversion happens with fx-rates later).
 */
export async function recordProductCost(
  sql: Db,
  productId: string,
  runId: string,
): Promise<number> {
  const [row] = await sql<{ agents: string; sessions: number; rubric: string }[]>`
    select coalesce(sum(a.cost_usd_micros), 0)::text as agents, count(a.id)::int as sessions,
           coalesce((select (quality_report->'rubric'->>'cost_usd_micros')::bigint from products where id = ${productId}), 0)::text as rubric
    from agent_runs a where a.input->>'pipeline_run_id' = ${runId}`;
  const agents = Number(row?.agents ?? 0);
  const rubric = Number(row?.rubric ?? 0);
  const cost = {
    agents_usd_micros: agents,
    rubric_usd_micros: rubric,
    total_usd_micros: agents + rubric,
    agent_sessions: row?.sessions ?? 0,
    at: new Date().toISOString(),
  };
  await sql`
    update products set quality_report = coalesce(quality_report, '{}'::jsonb) || ${sql.json({ cost } as never)}
    where id = ${productId}`;
  return cost.total_usd_micros;
}

export interface PipelineHooks {
  launch(request: RunRequest, idempotencyKey: string): Promise<void>;
  render(a: { productId: string; pipelineRunId: string; idempotencyKey: string }): Promise<void>;
  rubric(a: { productId: string; pipelineRunId: string; idempotencyKey: string }): Promise<void>;
  publish(a: { productId: string; pipelineRunId: string; idempotencyKey: string }): Promise<void>;
}

export interface AdvanceDeps {
  sql: Sql;
  hooks: PipelineHooks;
  pricing: PricingDefaults;
  options?: PlanOptions;
}

export interface AdvanceResult {
  runId: string;
  state: string;
  productId?: string;
  actions: string[];
  skipped?: 'locked' | 'missing';
}

const journal = (sql: Db, event: Record<string, unknown>) =>
  sql.json({ at: new Date().toISOString(), ...event } as never);

/**
 * Plan and apply until the pipeline waits for external work (a session, a render) or stops.
 * One advance at a time per pipeline (advisory lock); external work is enqueued after commit.
 */
export async function advancePipeline(deps: AdvanceDeps, runId: string): Promise<AdvanceResult> {
  const result: AdvanceResult = { runId, state: '', actions: [] };
  for (let i = 0; i < 8; i++) {
    const external: PipelineAction[] = [];
    let again = false;
    const status = await deps.sql.begin(async (tx) => {
      const [lock] = await tx<{ ok: boolean }[]>`
        select pg_try_advisory_xact_lock(hashtextextended(${runId}, 0)) as ok`;
      if (!lock?.ok) return 'locked' as const;
      const f = await loadPipelineFacts(tx, runId);
      if (!f) return 'missing' as const;
      result.state = f.state;
      result.productId = f.productId;
      for (const a of planPipeline(f, deps.options)) {
        result.actions.push(a.kind === 'transition' ? `transition:${a.to}` : a.kind);
        switch (a.kind) {
          case 'transition':
            await tx`
              update pipeline_runs set state = ${a.to}, attempts = 0, last_error = null,
                steps = steps || jsonb_build_array(${journal(tx, { event: 'transition', from: f.state, to: a.to })}::jsonb)
              where id = ${runId} and state = ${f.state}`;
            await tx`update products set status = ${PRODUCT_STATUS[a.to]} where id = ${f.productId}`;
            if (a.to === 'product_qa_passed') await recordProductCost(tx, f.productId, runId);
            if (a.to === 'outline_ready')
              await tx`update opportunities set status = 'in_production'
                       where id = (select opportunity_id from products where id = ${f.productId})`;
            result.state = a.to;
            again = true;
            break;
          case 'assign_brand':
            await tx`update products set brand_id = ${a.brandId} where id = ${f.productId} and brand_id is null`;
            await tx`
              insert into decisions (id, made_by, kind, subject_type, subject_id, rationale_md, inputs)
              values (${newId()}, 'system', 'brand_reused', 'product', ${f.productId},
                      'Tienda de una sola marca (max_active_brands = 1, ADR-0012): se asigna la marca de la casa sin agente.',
                      ${tx.json({ brand_id: a.brandId, max_active_brands: 1 } as never)})`;
            again = true;
            break;
          case 'offers':
            await createDefaultOffers(tx, f.productId, deps.pricing);
            again = true;
            break;
          case 'autoverify':
            // No [[CHECK]] markers: nothing to verify, so no fact-checker session (cost).
            // Unsourced claims are still caught by compliance (§8.4-2) and the rubric.
            await tx`
              update product_sections s set status = 'fact_checked',
                fact_report = ${tx.json({ auto: true, reason: 'no [[CHECK]] markers', claims: [] } as never)}
              from product_components c
              where c.id = s.component_id and c.product_id = ${f.productId}
                and s.section_key = any(${a.sectionKeys}) and s.status = 'written' and s.check_markers = 0`;
            again = true;
            break;
          case 'fail':
            await tx`
              update pipeline_runs set state = 'failed', last_error = ${a.reason}, finished_at = now(),
                steps = steps || jsonb_build_array(${journal(tx, { event: 'failed', from: f.state, reason: a.reason })}::jsonb)
              where id = ${runId}`;
            await tx`update products set status = 'failed' where id = ${f.productId}`;
            await tx`
              insert into alerts (id, severity, code, message, context)
              values (${newId()}, 'warn', 'pipeline_failed', ${`Pipeline de producto falló en ${f.state}: ${a.reason}`},
                      ${tx.json({ pipeline_run_id: runId, product_id: f.productId } as never)})`;
            await tx`
              insert into decisions (id, made_by, kind, subject_type, subject_id, rationale_md, inputs)
              values (${newId()}, 'system', 'pipeline_failed', 'product', ${f.productId},
                      ${`El pipeline de producto falló en \`${f.state}\`: ${a.reason}. El CEO decide si reintentar o descartar.`},
                      ${tx.json({ pipeline_run_id: runId, state: f.state } as never)})`;
            result.state = 'failed';
            break;
          case 'launch':
          case 'render':
          case 'rubric':
          case 'publish':
            await tx`
              update pipeline_runs set
                steps = steps || jsonb_build_array(${journal(tx, { event: a.kind, key: a.idempotencyKey })}::jsonb)
              where id = ${runId}`;
            external.push(a);
            break;
          default:
            break;
        }
      }
      return 'ok' as const;
    });
    if (status !== 'ok') return { ...result, skipped: status };
    for (const a of external) {
      if (a.kind === 'launch') await deps.hooks.launch(a.request, a.idempotencyKey);
      else if (a.kind === 'render' || a.kind === 'rubric' || a.kind === 'publish')
        await deps.hooks[a.kind]({
          productId: result.productId!,
          pipelineRunId: runId,
          idempotencyKey: a.idempotencyKey,
        });
    }
    if (!again) break;
  }
  return result;
}

/** Live factory pipelines (oldest first). */
export async function livePipelines(sql: Db): Promise<string[]> {
  const rows = await sql<{ id: string }[]>`
    select id from pipeline_runs
    where finished_at is null
      and state = any(${FACTORY_STATES.filter((s) => s !== 'page_published') as string[]})
    order by created_at`;
  return rows.map((r) => r.id);
}

export interface ApproveInput {
  opportunityKey: string;
  decidedBy: string;
  reason: string;
  maxParallelPipelines: number;
}

/**
 * Approve a scored opportunity and open its product pipeline (§9.1 `approved`). Respects
 * max_parallel_pipelines and one live pipeline per niche. Idempotent per opportunity.
 */
export async function approveOpportunity(
  sql: Sql,
  input: ApproveInput,
): Promise<{ productId: string; pipelineRunId: string; created: boolean }> {
  return sql.begin(async (tx) => {
    const [opp] = await tx<
      {
        id: string;
        key: string | null;
        title: string;
        status: string;
        niche_id: string | null;
        risk_flags: string[];
        source_ids: string[];
      }[]
    >`
      select id, key, title, status, niche_id, risk_flags, source_ids
      from opportunities where key = ${input.opportunityKey} for update`;
    if (!opp) throw new Error(`unknown opportunity ${input.opportunityKey}`);
    const [existing] = await tx<{ product_id: string; run_id: string }[]>`
      select p.id as product_id, r.id as run_id from products p
      join pipeline_runs r on r.product_id = p.id and r.finished_at is null
      where p.opportunity_id = ${opp.id}`;
    if (existing)
      return { productId: existing.product_id, pipelineRunId: existing.run_id, created: false };
    if (!['scored', 'approved'].includes(opp.status))
      throw new Error(`opportunity ${input.opportunityKey} is ${opp.status}`);
    await tx`select pg_advisory_xact_lock(hashtextextended('pipeline-approvals', 0))`;
    const live = await tx<{ niche_id: string | null }[]>`
      select o.niche_id from pipeline_runs r
      join products p on p.id = r.product_id left join opportunities o on o.id = p.opportunity_id
      where r.finished_at is null and r.state = any(${FACTORY_STATES.filter((s) => s !== 'offer_set') as string[]})`;
    if (live.length >= input.maxParallelPipelines)
      throw new Error(
        `${live.length} product pipelines already running (max_parallel_pipelines ${input.maxParallelPipelines})`,
      );
    if (opp.niche_id && live.some((l) => l.niche_id === opp.niche_id))
      throw new Error('a product of this niche is already in production (one pipeline per niche)');
    const [prior] = await tx<{ id: string }[]>`
      select id from products where opportunity_id = ${opp.id}`;
    if (prior) throw new Error(`opportunity ${input.opportunityKey} already produced ${prior.id}`);
    const productId = newId();
    const pipelineRunId = newId();
    await tx`
      insert into products (id, opportunity_id, slug, name, promise, audience, status, risk_flags, source_ids)
      values (${productId}, ${opp.id}, ${opp.key ?? `opp-${opp.id.slice(0, 8)}`}, ${opp.title},
              'pendiente (la define product-architect)', '{}'::jsonb, 'planning', ${opp.risk_flags}, ${opp.source_ids})`;
    await tx`
      update opportunities set status = 'approved', decided_by = ${input.decidedBy},
        decision_reason = ${input.reason}
      where id = ${opp.id}`;
    await tx`
      insert into pipeline_runs (id, product_id, state, steps, started_at)
      values (${pipelineRunId}, ${productId}, 'approved',
              ${tx.json([{ at: new Date().toISOString(), event: 'approved', by: input.decidedBy }] as never)}, now())`;
    await tx`
      insert into decisions (id, made_by, kind, subject_type, subject_id, rationale_md, inputs)
      values (${newId()}, ${input.decidedBy}, 'opportunity_approved', 'opportunity', ${opp.id}, ${input.reason},
              ${tx.json({ opportunity_key: opp.key, product_id: productId, pipeline_run_id: pipelineRunId } as never)})`;
    return { productId, pipelineRunId, created: true };
  });
}

export interface RetryInput {
  productSlug: string;
  decidedBy: string;
  reason: string;
}

/**
 * Reopen a product whose last pipeline failed (§9.1: "el CEO decide si reintentar"): a new
 * pipeline run starts in the state the failed one stopped at, keeping the written content, and
 * the compliance rounds start over (the last review's fixes are still pending, so the writers
 * apply them first). Idempotent: an already reopened product returns its live run.
 */
export async function retryPipeline(
  sql: Sql,
  input: RetryInput,
): Promise<{ productId: string; pipelineRunId: string; state: FactoryState; created: boolean }> {
  return sql.begin(async (tx) => {
    const [p] = await tx<{ id: string }[]>`
      select id from products where slug = ${input.productSlug} for update`;
    if (!p) throw new Error(`unknown product ${input.productSlug}`);
    const [live] = await tx<{ id: string; state: FactoryState }[]>`
      select id, state from pipeline_runs where product_id = ${p.id} and finished_at is null`;
    if (live) return { productId: p.id, pipelineRunId: live.id, state: live.state, created: false };
    const [last] = await tx<
      { id: string; state: string; steps: { event?: string; from?: string }[] }[]
    >`
      select id, state, steps from pipeline_runs where product_id = ${p.id}
      order by created_at desc limit 1`;
    if (last?.state !== 'failed')
      throw new Error(`last pipeline of ${input.productSlug} did not fail`);
    const from = [...last.steps].reverse().find((s) => s.event === 'failed')?.from;
    if (!from || !(FACTORY_STATES as readonly string[]).includes(from))
      throw new Error(`cannot tell where the pipeline of ${input.productSlug} stopped`);
    const state = from as FactoryState;
    const pipelineRunId = newId();
    await tx`
      insert into pipeline_runs (id, product_id, state, steps, started_at)
      values (${pipelineRunId}, ${p.id}, ${state},
              ${tx.json([{ at: new Date().toISOString(), event: 'retried', by: input.decidedBy, after: last.id }] as never)}, now())`;
    await tx`
      update products set status = ${PRODUCT_STATUS[state]},
        compliance_report = case when compliance_report is null then null
                                 else jsonb_set(compliance_report, '{round}', '0'::jsonb) end,
        -- A check that failed is run again: drop its result (and attempts) so the planner redoes it.
        quality_report = case when quality_report is null then null else quality_report
          - (case when quality_report->'deterministic'->>'passed' = 'false' then 'deterministic' else '' end)
          - (case when quality_report->'rubric'->>'passed' = 'false' then 'rubric' else '' end)
          - (case when quality_report->'listing'->>'passed' = 'false' then 'listing' else '' end) end
      where id = ${p.id}`;
    await tx`
      insert into decisions (id, made_by, kind, subject_type, subject_id, rationale_md, inputs)
      values (${newId()}, ${input.decidedBy}, 'pipeline_retried', 'product', ${p.id}, ${input.reason},
              ${tx.json({ failed_run_id: last.id, pipeline_run_id: pipelineRunId, state } as never)})`;
    return { productId: p.id, pipelineRunId, state, created: true };
  });
}
