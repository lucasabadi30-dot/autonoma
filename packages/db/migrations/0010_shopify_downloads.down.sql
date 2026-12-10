DROP INDEX IF EXISTS "download_events_external_order_idx";
ALTER TABLE "download_events" DROP COLUMN IF EXISTS "external_order";
