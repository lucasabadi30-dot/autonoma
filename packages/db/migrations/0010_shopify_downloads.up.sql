-- ADR-0012: downloads from Shopify orders (no orders row of ours): keyed by `shopify:<order id>`.
ALTER TABLE "download_events" ADD COLUMN IF NOT EXISTS "external_order" text;
CREATE INDEX IF NOT EXISTS "download_events_external_order_idx" ON "download_events" ("external_order") WHERE "external_order" IS NOT NULL;
