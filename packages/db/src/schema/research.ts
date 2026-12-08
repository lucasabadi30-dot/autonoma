import { sql } from 'drizzle-orm';
import {
  bigint,
  jsonb,
  numeric,
  pgTable,
  text,
  uuid,
  vector,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { idPk, timestamps, tstz } from './_common.js';

// §6.2 Investigación y oportunidades
export const researchRuns = pgTable('research_runs', {
  id: idPk(),
  kind: text('kind').notNull(),
  market: text('market').notNull(),
  status: text('status').notNull(),
  agentSessionId: text('agent_session_id'),
  costUsdMicros: bigint('cost_usd_micros', { mode: 'bigint' }).default(sql`0`),
  summaryMd: text('summary_md'),
  startedAt: tstz('started_at'),
  finishedAt: tstz('finished_at'),
  ...timestamps,
});

export const sources = pgTable('sources', {
  id: idPk(),
  url: text('url').notNull(),
  title: text('title'),
  publisher: text('publisher'),
  retrievedAt: tstz('retrieved_at').notNull(),
  contentHash: text('content_hash'),
  reliability: text('reliability'),
  excerpt: text('excerpt'),
  ...timestamps,
});

export const researchFindings = pgTable('research_findings', {
  id: idPk(),
  researchRunId: uuid('research_run_id').references(() => researchRuns.id),
  kind: text('kind').notNull(),
  market: text('market').notNull(),
  title: text('title').notNull(),
  data: jsonb('data').notNull(),
  sourceIds: uuid('source_ids')
    .array()
    .notNull()
    .default(sql`'{}'`),
  embedding: vector('embedding', { dimensions: 1024 }),
  ...timestamps,
});

export const niches = pgTable('niches', {
  id: idPk(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  parentNicheId: uuid('parent_niche_id').references((): AnyPgColumn => niches.id),
  description: text('description'),
  status: text('status').notNull().default('candidate'),
  ...timestamps,
});

export const opportunities = pgTable('opportunities', {
  id: idPk(),
  nicheId: uuid('niche_id').references(() => niches.id),
  title: text('title').notNull(),
  thesisMd: text('thesis_md').notNull(),
  usEvidence: jsonb('us_evidence').notNull(),
  arEvidence: jsonb('ar_evidence').notNull(),
  proposedFormat: jsonb('proposed_format').notNull(),
  priceHypothesisCents: bigint('price_hypothesis_cents', { mode: 'bigint' }),
  scores: jsonb('scores').notNull(),
  totalScore: numeric('total_score', { precision: 5, scale: 2 }).notNull(),
  riskFlags: text('risk_flags')
    .array()
    .notNull()
    .default(sql`'{}'`),
  status: text('status').notNull().default('scored'),
  decidedBy: text('decided_by'),
  decisionReason: text('decision_reason'),
  sourceIds: uuid('source_ids')
    .array()
    .notNull()
    .default(sql`'{}'`),
  ...timestamps,
});
