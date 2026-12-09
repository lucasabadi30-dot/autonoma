import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  uniqueIndex,
  numeric,
  pgTable,
  text,
  uuid,
  vector,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { idPk, timestamps, tstz } from './_common.js';

// §6.2 Investigación y oportunidades
export const researchRuns = pgTable(
  'research_runs',
  {
    id: idPk(),
    kind: text('kind').notNull(),
    market: text('market').notNull(),
    status: text('status').notNull(),
    agentSessionId: text('agent_session_id'),
    costUsdMicros: bigint('cost_usd_micros', { mode: 'bigint' }).default(sql`0`),
    summaryMd: text('summary_md'),
    startedAt: tstz('started_at'),
    finishedAt: tstz('finished_at'),
    // Etapa 3 (ADR-0009): the agent's own reference for the run (idempotent upsert) and who ran it.
    runRef: text('run_ref'),
    agent: text('agent'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('research_runs_run_ref_key')
      .on(t.runRef)
      .where(sql`${t.runRef} is not null`),
    check('research_runs_market_chk', sql`${t.market} in ('US','AR')`),
    check(
      'research_runs_kind_chk',
      sql`${t.kind} in ('trend_scan','niche_deep_dive','competitor_scan','ad_scan')`,
    ),
    check('research_runs_status_chk', sql`${t.status} in ('running','completed','failed')`),
  ],
);

export const SOURCE_VERIFY_STATUSES = [
  'verified',
  'title_mismatch',
  'unreachable',
  'blocked',
  'invalid',
] as const;

export const sources = pgTable(
  'sources',
  {
    id: idPk(),
    url: text('url').notNull(),
    title: text('title'),
    publisher: text('publisher'),
    retrievedAt: tstz('retrieved_at').notNull(),
    contentHash: text('content_hash'),
    reliability: text('reliability'),
    excerpt: text('excerpt'),
    // Etapa 3: deterministic check that the URL exists and its title matches (§23 Etapa 3).
    verifyStatus: text('verify_status'),
    httpStatus: integer('http_status'),
    fetchedTitle: text('fetched_title'),
    verifiedAt: tstz('verified_at'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('sources_url_key').on(t.url),
    check(
      'sources_verify_status_chk',
      sql`${t.verifyStatus} in ('verified','title_mismatch','unreachable','blocked','invalid')`,
    ),
    check('sources_reliability_chk', sql`${t.reliability} in ('official','reputable','unknown')`),
  ],
);

export const researchFindings = pgTable(
  'research_findings',
  {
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
  },
  (t) => [
    uniqueIndex('research_findings_run_kind_title_key').on(t.researchRunId, t.kind, t.title),
    index('research_findings_market_created_idx').on(t.market, t.createdAt),
    check('research_findings_market_chk', sql`${t.market} in ('US','AR')`),
    check(
      'research_findings_kind_chk',
      sql`${t.kind} in ('trend','product_seen','pain_point','price_point','ad_pattern','competitor')`,
    ),
  ],
);

export const niches = pgTable('niches', {
  id: idPk(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  parentNicheId: uuid('parent_niche_id').references((): AnyPgColumn => niches.id),
  description: text('description'),
  status: text('status').notNull().default('candidate'),
  ...timestamps,
});

export const opportunities = pgTable(
  'opportunities',
  {
    id: idPk(),
    // Etapa 3: stable key for idempotent upserts by the analyst, and the evidence trail.
    key: text('key'),
    researchRunId: uuid('research_run_id').references(() => researchRuns.id),
    findingIds: uuid('finding_ids')
      .array()
      .notNull()
      .default(sql`'{}'`),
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
  },
  (t) => [
    uniqueIndex('opportunities_key_key')
      .on(t.key)
      .where(sql`${t.key} is not null`),
    check(
      'opportunities_status_chk',
      sql`${t.status} in ('scored','approved','rejected','in_production','launched','archived')`,
    ),
  ],
);
