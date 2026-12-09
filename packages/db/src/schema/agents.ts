import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  uniqueIndex,
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  uuid,
  vector,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { idPk, timestamps, tstz } from './_common.js';
import { products } from './catalog.js';

// §6.7 Agentes, decisiones, experimentos, aprendizaje
export const agentRuns = pgTable(
  'agent_runs',
  {
    id: idPk(),
    agent: text('agent').notNull(),
    runtime: text('runtime').notNull(),
    sessionId: text('session_id'),
    deploymentId: text('deployment_id'),
    trigger: text('trigger').notNull(),
    input: jsonb('input').notNull(),
    output: jsonb('output'),
    outputValid: boolean('output_valid'),
    status: text('status').notNull(),
    inputTokens: bigint('input_tokens', { mode: 'bigint' }),
    outputTokens: bigint('output_tokens', { mode: 'bigint' }),
    cacheReadTokens: bigint('cache_read_tokens', { mode: 'bigint' }),
    webSearches: integer('web_searches'),
    costUsdMicros: bigint('cost_usd_micros', { mode: 'bigint' }),
    runtimeMs: bigint('runtime_ms', { mode: 'bigint' }),
    error: text('error'),
    // ADR-0002 D5: when the single corrective nudge for a missing submit was sent.
    nudgedAt: tstz('nudged_at'),
    startedAt: tstz('started_at'),
    finishedAt: tstz('finished_at'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('agent_runs_session_id_key')
      .on(t.sessionId)
      .where(sql`${t.sessionId} is not null`),
    index('agent_runs_agent_created_idx').on(t.agent, t.createdAt),
    index('agent_runs_running_idx')
      .on(t.status)
      .where(sql`${t.status} = 'running'`),
    check('agent_runs_runtime_chk', sql`${t.runtime} in ('managed','sdk')`),
    check(
      'agent_runs_status_chk',
      sql`${t.status} in ('running','succeeded','failed','budget_reached','requires_action')`,
    ),
  ],
);

export const decisions = pgTable('decisions', {
  id: idPk(),
  madeBy: text('made_by').notNull(),
  kind: text('kind').notNull(),
  subjectType: text('subject_type').notNull(),
  subjectId: uuid('subject_id'),
  rationaleMd: text('rationale_md').notNull(),
  inputs: jsonb('inputs').notNull(),
  expectedOutcome: jsonb('expected_outcome'),
  reviewAt: tstz('review_at'),
  actualOutcome: jsonb('actual_outcome'),
  evaluation: text('evaluation'),
  ...timestamps,
});

export const experiments = pgTable('experiments', {
  id: idPk(),
  productId: uuid('product_id').references(() => products.id),
  hypothesis: text('hypothesis').notNull(),
  variable: text('variable').notNull(),
  variants: jsonb('variants').notNull(),
  metric: text('metric').notNull(),
  minSample: jsonb('min_sample').notNull(),
  status: text('status').notNull().default('running'),
  result: jsonb('result'),
  concludedAt: tstz('concluded_at'),
  ...timestamps,
});

export const learnings = pgTable('learnings', {
  id: idPk(),
  scope: text('scope').notNull(),
  scopeId: uuid('scope_id'),
  statement: text('statement').notNull(),
  evidence: jsonb('evidence').notNull(),
  confidence: numeric('confidence', { precision: 3, scale: 2 }).notNull(),
  status: text('status').notNull().default('active'),
  supersededBy: uuid('superseded_by').references((): AnyPgColumn => learnings.id),
  embedding: vector('embedding', { dimensions: 1024 }),
  ...timestamps,
});

export const pipelineRuns = pgTable(
  'pipeline_runs',
  {
    id: idPk(),
    productId: uuid('product_id').references(() => products.id),
    state: text('state').notNull(),
    steps: jsonb('steps').notNull(),
    lastError: text('last_error'),
    attempts: integer('attempts').notNull().default(0),
    nextRetryAt: tstz('next_retry_at'),
    startedAt: tstz('started_at'),
    finishedAt: tstz('finished_at'),
    ...timestamps,
  },
  (t) => [
    // §9.1: one live pipeline per product.
    uniqueIndex('pipeline_runs_live_product_key')
      .on(t.productId)
      .where(sql`${t.finishedAt} is null`),
    check(
      'pipeline_runs_state_chk',
      sql`${t.state} in ('approved','brand_ready','outline_ready','content_written','fact_checked','designed','product_qa_passed','offer_set','page_published','delivery_tested','creatives_ready','ads_launched','monitoring','scaled','paused','retired','failed','waiting_owner')`,
    ),
  ],
);
