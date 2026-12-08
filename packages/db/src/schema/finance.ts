import {
  bigint,
  boolean,
  date,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { idPk, timestamps } from './_common.js';

// §6.6 Finanzas
export const fxRates = pgTable(
  'fx_rates',
  {
    date: date('date').notNull(),
    pair: text('pair').notNull(),
    rate: numeric('rate', { precision: 18, scale: 6 }).notNull(),
    source: text('source').notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.date, t.pair, t.source] })],
);

export const costEntries = pgTable('cost_entries', {
  id: idPk(),
  date: date('date').notNull(),
  category: text('category').notNull(),
  vendor: text('vendor').notNull(),
  amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
  currency: text('currency').notNull(),
  allocatedToType: text('allocated_to_type'),
  allocatedToId: uuid('allocated_to_id'),
  source: text('source').notNull(),
  detail: jsonb('detail'),
  ...timestamps,
});

export const taxRules = pgTable('tax_rules', {
  id: idPk(),
  code: text('code').notNull().unique(),
  kind: text('kind').notNull(),
  rate: numeric('rate', { precision: 8, scale: 6 }),
  fixedCents: bigint('fixed_cents', { mode: 'bigint' }),
  appliesTo: text('applies_to').notNull(),
  recoverable: boolean('recoverable').notNull().default(false),
  validFrom: date('valid_from').notNull(),
  validTo: date('valid_to'),
  notes: text('notes'),
  ...timestamps,
});
