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
  uniqueIndex,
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
    /** Identity version: bumps when the brand-designer changes the identity (kit regenerated). */
    version: integer('version').notNull().default(1),
    /** ZIP of the brand kit (assets row), see @autonoma/brand-kit. */
    kitAssetId: uuid('kit_asset_id'),
    ...timestamps,
  },
  (t) => [
    check(
      'brands_status_chk',
      sql`${t.status} in ('draft','pending_owner_assets','active','paused','retired')`,
    ),
    check('brands_slug_chk', sql`${t.slug} ~ '^[a-z][a-z0-9-]{1,30}$'`),
    uniqueIndex('brands_subdomain_key')
      .on(t.subdomain)
      .where(sql`${t.subdomain} is not null`),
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
    // Etapa 4 (ADR-0010): template style, inherited risk flags and the verified sources
    // the product may cite (opportunity evidence plus what the fact-checker verifies).
    style: text('style'),
    riskFlags: text('risk_flags')
      .array()
      .notNull()
      .default(sql`'{}'`),
    sourceIds: uuid('source_ids')
      .array()
      .notNull()
      .default(sql`'{}'`),
    ...timestamps,
  },
  (t) => [
    unique('products_brand_slug_uq').on(t.brandId, t.slug),
    uniqueIndex('products_opportunity_key')
      .on(t.opportunityId)
      .where(sql`${t.opportunityId} is not null`),
    check('products_style_chk', sql`${t.style} is null or ${t.style} in ('clasico','moderno')`),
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
    // Etapa 4: stable key from the outline, which offer it belongs to, and its QA result.
    componentKey: text('component_key'),
    offerRole: text('offer_role'),
    qaReport: jsonb('qa_report'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('product_components_product_key_key')
      .on(t.productId, t.componentKey)
      .where(sql`${t.componentKey} is not null`),
    check(
      'product_components_offer_role_chk',
      sql`${t.offerRole} is null or ${t.offerRole} in ('main','bump')`,
    ),
    check(
      'product_components_status_chk',
      sql`${t.status} in ('pending','written','fact_checked','rendered','qa_passed','failed')`,
    ),
    check(
      'product_components_kind_chk',
      sql`${t.kind} in ('ebook','spreadsheet','calendar','checklist','guide','bonus_ebook','video','audio','template')`,
    ),
  ],
);

// Etapa 4: the text of ebook-like components, one row per outline section (§12.2).
export const productSections = pgTable(
  'product_sections',
  {
    id: idPk(),
    componentId: uuid('component_id')
      .notNull()
      .references(() => productComponents.id),
    sectionKey: text('section_key').notNull(),
    chapterIndex: integer('chapter_index').notNull(),
    sectionIndex: integer('section_index').notNull(),
    chapterTitle: text('chapter_title').notNull(),
    chapterObjective: text('chapter_objective'),
    title: text('title'),
    brief: text('brief').notNull(),
    targetWords: integer('target_words').notNull(),
    requiredSourceIds: uuid('required_source_ids')
      .array()
      .notNull()
      .default(sql`'{}'`),
    markdown: text('markdown'),
    sourceIds: uuid('source_ids')
      .array()
      .notNull()
      .default(sql`'{}'`),
    wordCount: integer('word_count'),
    checkMarkers: integer('check_markers').notNull().default(0),
    status: text('status').notNull().default('pending'),
    revision: integer('revision').notNull().default(0),
    writtenByRunId: uuid('written_by_run_id'),
    factReport: jsonb('fact_report'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('product_sections_component_key_key').on(t.componentId, t.sectionKey),
    check('product_sections_status_chk', sql`${t.status} in ('pending','written','fact_checked')`),
    check('product_sections_target_chk', sql`${t.targetWords} between 100 and 2500`),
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
