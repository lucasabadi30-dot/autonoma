import { sql } from 'drizzle-orm';
import {
  bigint,
  date,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  uuid,
} from 'drizzle-orm/pg-core';
import { idPk, timestamps, tstz } from './_common.js';
import { products } from './catalog.js';

// §6.5 Publicidad
export const adAccounts = pgTable('ad_accounts', {
  id: idPk(),
  metaAdAccountId: text('meta_ad_account_id').notNull().unique(),
  currency: text('currency').notNull(),
  timezone: text('timezone').notNull(),
  spendCapCents: bigint('spend_cap_cents', { mode: 'bigint' }),
  status: text('status').notNull(),
  lastCheckedAt: tstz('last_checked_at'),
  ...timestamps,
});

export const adAngles = pgTable('ad_angles', {
  id: idPk(),
  productId: uuid('product_id').references(() => products.id),
  name: text('name').notNull(),
  pain: text('pain'),
  desire: text('desire'),
  promise: text('promise'),
  awarenessStage: text('awareness_stage'),
  hypothesis: text('hypothesis'),
  ...timestamps,
});

export const creatives = pgTable('creatives', {
  id: idPk(),
  productId: uuid('product_id').references(() => products.id),
  angleId: uuid('angle_id').references(() => adAngles.id),
  format: text('format').notNull(),
  hook: text('hook'),
  primaryText: text('primary_text'),
  headline: text('headline'),
  description: text('description'),
  cta: text('cta'),
  assetIds: uuid('asset_ids').array().notNull(),
  script: jsonb('script'),
  compliance: jsonb('compliance'),
  metaCreativeId: text('meta_creative_id'),
  status: text('status').notNull().default('draft'),
  ...timestamps,
});

export const campaigns = pgTable('campaigns', {
  id: idPk(),
  productId: uuid('product_id').references(() => products.id),
  adAccountId: uuid('ad_account_id').references(() => adAccounts.id),
  metaCampaignId: text('meta_campaign_id').unique(),
  name: text('name').notNull(),
  objective: text('objective').notNull(),
  statusDesired: text('status_desired').notNull(),
  statusEffective: text('status_effective'),
  dailyBudgetCents: bigint('daily_budget_cents', { mode: 'bigint' }),
  template: text('template').notNull(),
  launchedAt: tstz('launched_at'),
  lastVerifiedAt: tstz('last_verified_at'),
  verification: jsonb('verification'),
  ...timestamps,
});

export const adsets = pgTable('adsets', {
  id: idPk(),
  campaignId: uuid('campaign_id').references(() => campaigns.id),
  angleId: uuid('angle_id').references(() => adAngles.id),
  metaAdsetId: text('meta_adset_id').unique(),
  name: text('name').notNull(),
  targeting: jsonb('targeting').notNull(),
  optimization: jsonb('optimization').notNull(),
  statusDesired: text('status_desired').notNull(),
  statusEffective: text('status_effective'),
  dailyBudgetCents: bigint('daily_budget_cents', { mode: 'bigint' }),
  ...timestamps,
});

export const ads = pgTable('ads', {
  id: idPk(),
  adsetId: uuid('adset_id').references(() => adsets.id),
  creativeId: uuid('creative_id').references(() => creatives.id),
  metaAdId: text('meta_ad_id').unique(),
  name: text('name').notNull(),
  statusDesired: text('status_desired').notNull(),
  statusEffective: text('status_effective'),
  reviewFeedback: jsonb('review_feedback'),
  ...timestamps,
});

export const adInsightsDaily = pgTable(
  'ad_insights_daily',
  {
    date: date('date').notNull(),
    metaAdId: text('meta_ad_id').notNull(),
    spendCents: bigint('spend_cents', { mode: 'bigint' }).notNull(),
    impressions: bigint('impressions', { mode: 'bigint' }),
    reach: bigint('reach', { mode: 'bigint' }),
    frequency: numeric('frequency'),
    clicks: bigint('clicks', { mode: 'bigint' }),
    linkClicks: bigint('link_clicks', { mode: 'bigint' }),
    ctr: numeric('ctr'),
    cpmCents: bigint('cpm_cents', { mode: 'bigint' }),
    cpcCents: bigint('cpc_cents', { mode: 'bigint' }),
    purchases: integer('purchases'),
    purchaseValueCents: bigint('purchase_value_cents', { mode: 'bigint' }),
    addToCart: integer('add_to_cart'),
    initiateCheckout: integer('initiate_checkout'),
    video3sViews: bigint('video_3s_views', { mode: 'bigint' }),
    thruplays: bigint('thruplays', { mode: 'bigint' }),
    raw: jsonb('raw').notNull(),
    syncedAt: tstz('synced_at').notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.date, t.metaAdId] })],
);

export const spendLedger = pgTable('spend_ledger', {
  id: idPk(),
  date: date('date').notNull(),
  scope: text('scope').notNull(),
  scopeId: uuid('scope_id'),
  committedCents: bigint('committed_cents', { mode: 'bigint' })
    .notNull()
    .default(sql`0`),
  actualCents: bigint('actual_cents', { mode: 'bigint' })
    .notNull()
    .default(sql`0`),
  currency: text('currency').notNull(),
  ...timestamps,
});
