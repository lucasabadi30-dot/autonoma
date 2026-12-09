DROP INDEX IF EXISTS "human_tasks_dedupe_key";
ALTER TABLE "human_tasks" DROP COLUMN IF EXISTS "values";
ALTER TABLE "human_tasks" DROP COLUMN IF EXISTS "fields";
ALTER TABLE "human_tasks" DROP COLUMN IF EXISTS "dedupe_key";

DROP INDEX IF EXISTS "brands_subdomain_key";
ALTER TABLE "brands" DROP CONSTRAINT IF EXISTS "brands_slug_chk";
ALTER TABLE "brands" DROP COLUMN IF EXISTS "kit_asset_id";
ALTER TABLE "brands" DROP COLUMN IF EXISTS "version";
