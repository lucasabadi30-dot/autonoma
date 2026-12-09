-- Etapa 5: brands and owner tasks (ADR-0011). Brand kit and identity version; unique
-- subdomain; owner tasks with fields to fill (page_id, pixel_id) and a dedupe key.
ALTER TABLE "brands" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;
ALTER TABLE "brands" ADD COLUMN "kit_asset_id" uuid;
ALTER TABLE "brands" ADD CONSTRAINT "brands_slug_chk" CHECK ("brands"."slug" ~ '^[a-z][a-z0-9-]{1,30}$');
CREATE UNIQUE INDEX "brands_subdomain_key" ON "brands" USING btree ("subdomain") WHERE "brands"."subdomain" is not null;

ALTER TABLE "human_tasks" ADD COLUMN "dedupe_key" text;
ALTER TABLE "human_tasks" ADD COLUMN "fields" jsonb DEFAULT '[]'::jsonb NOT NULL;
ALTER TABLE "human_tasks" ADD COLUMN "values" jsonb;
CREATE UNIQUE INDEX "human_tasks_dedupe_key" ON "human_tasks" USING btree ("dedupe_key") WHERE "human_tasks"."dedupe_key" is not null;
