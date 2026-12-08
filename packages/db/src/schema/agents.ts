import {
  bigint,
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
export const agentRuns = pgTable('agent_runs', {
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
  startedAt: tstz('started_at'),
  finishedAt: tstz('finished_at'),
  ...timestamps,
});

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

export const pipelineRuns = pgTable('pipeline_runs', {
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
});
