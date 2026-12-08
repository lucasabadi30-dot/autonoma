import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { idPk, timestamps, tstz } from './_common.js';
import { niches, opportunities } from './research.js';

// §6.3 Marcas, productos y activos
export const brands = pgTable(
  'brands',
  {
    id: idPk(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    nicheId: uuid('niche_id').references(() => niches.id),
    status: text('status').notNull().default('draft'),
    domain: text('domain'),
    subdomain: text('subdomain'),
    identity: jsonb('identity').notNull(),
    metaPageId: text('meta_page_id'),
    instagramUserId: text('instagram_user_id'),
    metaPixelId: text('meta_pixel_id'),
    legalEntity: jsonb('legal_entity').notNull(),
    ...timestamps,
  },
  (t) => [
    check(
      'brands_status_chk',
      sql`${t.status} in ('draft','pending_owner_assets','active','paused','retired')`,
    ),
  ],
);

export const products = pgTable(
  'products',
  {
    id: idPk(),
    opportunityId: uuid('opportunity_id').references(() => opportunities.id),
    brandId: uuid('brand_id').references(() => brands.id),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    promise: text('promise').notNull(),
    audience: jsonb('audience').notNull(),
    outline: jsonb('outline'),
    status: text('status').notNull().default('planning'),
    qualityReport: jsonb('quality_report'),
    complianceReport: jsonb('compliance_report'),
    version: integer('version').notNull().default(1),
    ...timestamps,
  },
  (t) => [
    unique('products_brand_slug_uq').on(t.brandId, t.slug),
    check(
      'products_status_chk',
      sql`${t.status} in ('planning','writing','fact_checking','designing','qa','ready','live','paused','retired','failed')`,
    ),
  ],
);

export const productComponents = pgTable(
  'product_components',
  {
    id: idPk(),
    productId: uuid('product_id').references(() => products.id),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    isBonus: boolean('is_bonus').notNull().default(false),
    sortOrder: integer('sort_order').notNull(),
    spec: jsonb('spec').notNull(),
    status: text('status').notNull().default('pending'),
    ...timestamps,
  },
  (t) => [
    check(
      'product_components_kind_chk',
      sql`${t.kind} in ('ebook','spreadsheet','calendar','checklist','guide','bonus_ebook','video','audio','template')`,
    ),
  ],
);

export const assets = pgTable('assets', {
  id: idPk(),
  ownerType: text('owner_type').notNull(),
  ownerId: uuid('owner_id').notNull(),
  kind: text('kind').notNull(),
  storageBucket: text('storage_bucket').notNull(),
  storagePath: text('storage_path').notNull(),
  bytes: bigint('bytes', { mode: 'bigint' }),
  sha256: text('sha256'),
  width: integer('width'),
  height: integer('height'),
  durationMs: integer('duration_ms'),
  generator: jsonb('generator'),
  aiGenerated: boolean('ai_generated').notNull().default(false),
  status: text('status').notNull().default('ready'),
  ...timestamps,
});

export const offers = pgTable(
  'offers',
  {
    id: idPk(),
    productId: uuid('product_id').references(() => products.id),
    name: text('name').notNull(),
    kind: text('kind').notNull().default('main'),
    priceCents: bigint('price_cents', { mode: 'bigint' }).notNull(),
    compareAtCents: bigint('compare_at_cents', { mode: 'bigint' }),
    currency: text('currency').notNull().default('ARS'),
    includes: uuid('includes').array().notNull(),
    active: boolean('active').notNull().default(true),
    validFrom: tstz('valid_from'),
    validTo: tstz('valid_to'),
    ...timestamps,
  },
  (t) => [
    check('offers_kind_chk', sql`${t.kind} in ('main','bump','pack','upsell')`),
    check('offers_price_chk', sql`${t.priceCents} >= 0`),
  ],
);

export const pages = pgTable(
  'pages',
  {
    id: idPk(),
    brandId: uuid('brand_id').references(() => brands.id),
    productId: uuid('product_id').references(() => products.id),
    path: text('path').notNull(),
    spec: jsonb('spec').notNull(),
    version: integer('version').notNull(),
    status: text('status').notNull().default('draft'),
    publishedAt: tstz('published_at'),
    lighthouse: jsonb('lighthouse'),
    ...timestamps,
  },
  (t) => [
    unique('pages_brand_path_version_uq').on(t.brandId, t.path, t.version),
    check('pages_status_chk', sql`${t.status} in ('draft','published','archived')`),
  ],
);
