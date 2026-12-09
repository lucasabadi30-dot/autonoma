DROP INDEX IF EXISTS "pipeline_runs_live_product_key";
ALTER TABLE "pipeline_runs" DROP CONSTRAINT IF EXISTS "pipeline_runs_state_chk";

DROP TABLE IF EXISTS "product_sections";

DROP INDEX IF EXISTS "product_components_product_key_key";
ALTER TABLE "product_components" DROP CONSTRAINT IF EXISTS "product_components_status_chk";
ALTER TABLE "product_components" DROP CONSTRAINT IF EXISTS "product_components_offer_role_chk";
ALTER TABLE "product_components" DROP COLUMN IF EXISTS "qa_report";
ALTER TABLE "product_components" DROP COLUMN IF EXISTS "offer_role";
ALTER TABLE "product_components" DROP COLUMN IF EXISTS "component_key";

DROP INDEX IF EXISTS "products_opportunity_key";
ALTER TABLE "products" DROP CONSTRAINT IF EXISTS "products_style_chk";
ALTER TABLE "products" DROP COLUMN IF EXISTS "source_ids";
ALTER TABLE "products" DROP COLUMN IF EXISTS "risk_flags";
ALTER TABLE "products" DROP COLUMN IF EXISTS "style";
