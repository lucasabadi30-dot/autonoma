import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { idPk, timestamps, tstz } from './_common.js';

// §6.1 Configuración, gobierno y auditoría
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  version: integer('version').notNull().default(1),
  updatedBy: text('updated_by').notNull(),
  ...timestamps,
});

export const budgetPolicies = pgTable(
  'budget_policies',
  {
    id: idPk(),
    scope: text('scope').notNull(),
    scopeId: uuid('scope_id'),
    period: text('period').notNull(),
    capCents: bigint('cap_cents', { mode: 'bigint' }).notNull(),
    currency: text('currency').notNull().default('ARS'),
    active: boolean('active').notNull().default(true),
    createdBy: text('created_by').notNull(),
    ...timestamps,
  },
  (t) => [
    check('budget_policies_scope_chk', sql`${t.scope} in ('global','brand','product','campaign')`),
    check('budget_policies_period_chk', sql`${t.period} in ('day','month','lifetime')`),
    check('budget_policies_cap_chk', sql`${t.capCents} >= 0`),
  ],
);

export const governorDecisions = pgTable(
  'governor_decisions',
  {
    id: idPk(),
    action: text('action').notNull(),
    request: jsonb('request').notNull(),
    verdict: text('verdict').notNull(),
    reasons: jsonb('reasons').notNull(),
    policySnapshot: jsonb('policy_snapshot').notNull(),
    correlationId: text('correlation_id').notNull(),
    ...timestamps,
  },
  (t) => [
    check(
      'governor_decisions_verdict_chk',
      sql`${t.verdict} in ('allow','deny','allow_with_changes','needs_owner')`,
    ),
  ],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: idPk(),
    actor: text('actor').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    input: jsonb('input'),
    output: jsonb('output'),
    status: text('status').notNull(),
    error: text('error'),
    idempotencyKey: text('idempotency_key'),
    correlationId: text('correlation_id').notNull(),
    durationMs: integer('duration_ms'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('audit_log_action_idem_uq')
      .on(t.action, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
  ],
);

export const humanTasks = pgTable(
  'human_tasks',
  {
    id: idPk(),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    instructionsMd: text('instructions_md').notNull(),
    blockingEntityType: text('blocking_entity_type'),
    blockingEntityId: uuid('blocking_entity_id'),
    status: text('status').notNull().default('open'),
    dueAt: tstz('due_at'),
    doneAt: tstz('done_at'),
    doneNote: text('done_note'),
    /** Stable key so the same request is not opened twice (e.g. brand:<id>:facebook_page). */
    dedupeKey: text('dedupe_key'),
    /** Values the owner must enter: [{ key, label, pattern, hint }] (validated on submit). */
    fields: jsonb('fields').notNull().default([]),
    /** What the owner entered, keyed by field key. */
    values: jsonb('values'),
    ...timestamps,
  },
  (t) => [
    check('human_tasks_status_chk', sql`${t.status} in ('open','done','dismissed')`),
    uniqueIndex('human_tasks_dedupe_key')
      .on(t.dedupeKey)
      .where(sql`${t.dedupeKey} is not null`),
  ],
);

export const alerts = pgTable(
  'alerts',
  {
    id: idPk(),
    severity: text('severity').notNull(),
    code: text('code').notNull(),
    message: text('message').notNull(),
    context: jsonb('context'),
    acknowledgedAt: tstz('acknowledged_at'),
    ...timestamps,
  },
  (t) => [check('alerts_severity_chk', sql`${t.severity} in ('info','warn','critical')`)],
);

export const killSwitch = pgTable(
  'kill_switch',
  {
    id: integer('id').primaryKey().default(1),
    engaged: boolean('engaged').notNull().default(false),
    reason: text('reason'),
    engagedAt: tstz('engaged_at'),
    engagedBy: text('engaged_by'),
    ...timestamps,
  },
  (t) => [check('kill_switch_single_row_chk', sql`${t.id} = 1`)],
);

// ADR-0005: per-agent Ops API tokens. Only an HMAC of the token is stored.
export const agentTokens = pgTable(
  'agent_tokens',
  {
    id: idPk(),
    agent: text('agent').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    scopes: text('scopes').array().notNull(),
    active: boolean('active').notNull().default(true),
    note: text('note'),
    lastUsedAt: tstz('last_used_at'),
    revokedAt: tstz('revoked_at'),
    ...timestamps,
  },
  (t) => [
    index('agent_tokens_agent_idx').on(t.agent),
    check('agent_tokens_revoked_chk', sql`${t.active} or ${t.revokedAt} is not null`),
  ],
);
