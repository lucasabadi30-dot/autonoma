import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  inet,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { citext, idPk, timestamps, tstz } from './_common.js';
import { assets, brands, offers, products } from './catalog.js';

// §6.4 Ventas, pagos, entregas, facturas
export const customers = pgTable('customers', {
  id: idPk(),
  email: citext('email').notNull().unique(),
  name: text('name'),
  phone: text('phone'),
  marketingConsent: boolean('marketing_consent').notNull().default(false),
  firstSeenAt: tstz('first_seen_at').notNull().defaultNow(),
  ...timestamps,
});

export const orders = pgTable(
  'orders',
  {
    id: idPk(),
    publicCode: text('public_code').notNull().unique(),
    customerId: uuid('customer_id').references(() => customers.id),
    brandId: uuid('brand_id').references(() => brands.id),
    productId: uuid('product_id').references(() => products.id),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    currency: text('currency').notNull().default('ARS'),
    bumpOffered: boolean('bump_offered').notNull().default(false),
    bumpAccepted: boolean('bump_accepted').notNull().default(false),
    status: text('status').notNull().default('created'),
    attribution: jsonb('attribution'),
    clientIp: inet('client_ip'),
    userAgent: text('user_agent'),
    consentSnapshot: jsonb('consent_snapshot'),
    ...timestamps,
  },
  (t) => [
    check(
      'orders_status_chk',
      sql`${t.status} in ('created','pending_payment','paid','delivered','refunded','charged_back','cancelled','expired')`,
    ),
    check('orders_amount_chk', sql`${t.amountCents} >= 0`),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: idPk(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    offerId: uuid('offer_id')
      .notNull()
      .references(() => offers.id),
    kind: text('kind').notNull(),
    unitPriceCents: bigint('unit_price_cents', { mode: 'bigint' }).notNull(),
    quantity: integer('quantity').notNull().default(1),
    ...timestamps,
  },
  (t) => [check('order_items_kind_chk', sql`${t.kind} in ('main','bump','pack','upsell')`)],
);

export const payments = pgTable(
  'payments',
  {
    id: idPk(),
    orderId: uuid('order_id').references(() => orders.id),
    provider: text('provider').notNull().default('mercadopago'),
    // ADR-0003 M5: MP Orders API — order id + transaction (payment) id.
    providerOrderId: text('provider_order_id'),
    providerPaymentId: text('provider_payment_id').notNull(),
    status: text('status').notNull(),
    statusDetail: text('status_detail'),
    methodType: text('method_type'),
    methodId: text('method_id'),
    installments: integer('installments'),
    grossCents: bigint('gross_cents', { mode: 'bigint' }).notNull(),
    feeCents: bigint('fee_cents', { mode: 'bigint' }),
    netCents: bigint('net_cents', { mode: 'bigint' }),
    moneyReleaseDate: tstz('money_release_date'),
    raw: jsonb('raw').notNull(),
    lastSyncedAt: tstz('last_synced_at').notNull(),
    ...timestamps,
  },
  (t) => [unique('payments_provider_payment_uq').on(t.provider, t.providerPaymentId)],
);

export const paymentEvents = pgTable(
  'payment_events',
  {
    id: idPk(),
    provider: text('provider').notNull(),
    eventId: text('event_id'),
    requestId: text('request_id'),
    topic: text('topic'),
    resourceId: text('resource_id'),
    signatureValid: boolean('signature_valid').notNull(),
    payload: jsonb('payload').notNull(),
    processedAt: tstz('processed_at'),
    processError: text('process_error'),
    ...timestamps,
  },
  (t) => [unique('payment_events_provider_request_uq').on(t.provider, t.requestId)],
);

export const deliveries = pgTable(
  'deliveries',
  {
    id: idPk(),
    orderId: uuid('order_id')
      .references(() => orders.id)
      .unique(),
    tokenHash: text('token_hash').notNull().unique(),
    status: text('status').notNull().default('pending'),
    emailMessageId: text('email_message_id'),
    sentAt: tstz('sent_at'),
    firstDownloadAt: tstz('first_download_at'),
    downloadCount: integer('download_count').notNull().default(0),
    maxDownloads: integer('max_downloads').notNull().default(20),
    expiresAt: tstz('expires_at').notNull(),
    lastError: text('last_error'),
    ...timestamps,
  },
  (t) => [
    check(
      'deliveries_status_chk',
      sql`${t.status} in ('pending','sent','opened','downloaded','failed','revoked')`,
    ),
  ],
);

export const downloadEvents = pgTable(
  'download_events',
  {
    id: idPk(),
    deliveryId: uuid('delivery_id').references(() => deliveries.id),
    assetId: uuid('asset_id').references(() => assets.id),
    /** ADR-0012: `shopify:<order id>` for downloads from Shopify orders. */
    externalOrder: text('external_order'),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    ...timestamps,
  },
  (t) => [
    index('download_events_external_order_idx')
      .on(t.externalOrder)
      .where(sql`${t.externalOrder} is not null`),
  ],
);

export const refunds = pgTable('refunds', {
  id: idPk(),
  orderId: uuid('order_id').references(() => orders.id),
  paymentId: uuid('payment_id').references(() => payments.id),
  providerRefundId: text('provider_refund_id'),
  amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
  reason: text('reason').notNull(),
  initiatedBy: text('initiated_by').notNull(),
  status: text('status').notNull(),
  ...timestamps,
});

export const chargebacks = pgTable('chargebacks', {
  id: idPk(),
  paymentId: uuid('payment_id').references(() => payments.id),
  providerChargebackId: text('provider_chargeback_id'),
  amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
  status: text('status').notNull(),
  raw: jsonb('raw'),
  ...timestamps,
});

export const invoices = pgTable(
  'invoices',
  {
    id: idPk(),
    orderId: uuid('order_id')
      .references(() => orders.id)
      .unique(),
    type: text('type').notNull().default('C'),
    pointOfSale: integer('point_of_sale').notNull(),
    number: bigint('number', { mode: 'bigint' }),
    cae: text('cae'),
    caeDue: date('cae_due'),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    status: text('status').notNull().default('pending'),
    rawRequest: jsonb('raw_request'),
    rawResponse: jsonb('raw_response'),
    pdfAssetId: uuid('pdf_asset_id').references(() => assets.id),
    lastError: text('last_error'),
    ...timestamps,
  },
  (t) => [
    check('invoices_status_chk', sql`${t.status} in ('pending','issued','failed','not_required')`),
  ],
);

export const regretRequests = pgTable('regret_requests', {
  id: idPk(),
  orderCode: text('order_code'),
  email: citext('email').notNull(),
  message: text('message'),
  trackingCode: text('tracking_code').notNull().unique(),
  status: text('status').notNull().default('received'),
  respondedAt: tstz('responded_at'),
  ...timestamps,
});
