-- Etapa 4: product factory (ADR-0010). Sections of ebook-like components, component keys,
-- one live pipeline per product, product style/risk flags/allowed sources.
ALTER TABLE "products" ADD COLUMN "style" text;
ALTER TABLE "products" ADD COLUMN "risk_flags" text[] DEFAULT '{}' NOT NULL;
ALTER TABLE "products" ADD COLUMN "source_ids" uuid[] DEFAULT '{}' NOT NULL;
ALTER TABLE "products" ADD CONSTRAINT "products_style_chk" CHECK ("products"."style" is null or "products"."style" in ('clasico','moderno'));
CREATE UNIQUE INDEX "products_opportunity_key" ON "products" USING btree ("opportunity_id") WHERE "products"."opportunity_id" is not null;

ALTER TABLE "product_components" ADD COLUMN "component_key" text;
ALTER TABLE "product_components" ADD COLUMN "offer_role" text;
ALTER TABLE "product_components" ADD COLUMN "qa_report" jsonb;
ALTER TABLE "product_components" ADD CONSTRAINT "product_components_offer_role_chk" CHECK ("product_components"."offer_role" is null or "product_components"."offer_role" in ('main','bump'));
ALTER TABLE "product_components" ADD CONSTRAINT "product_components_status_chk" CHECK ("product_components"."status" in ('pending','written','fact_checked','rendered','qa_passed','failed'));
CREATE UNIQUE INDEX "product_components_product_key_key" ON "product_components" USING btree ("product_id","component_key") WHERE "product_components"."component_key" is not null;

CREATE TABLE "product_sections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"component_id" uuid NOT NULL,
	"section_key" text NOT NULL,
	"chapter_index" integer NOT NULL,
	"section_index" integer NOT NULL,
	"chapter_title" text NOT NULL,
	"chapter_objective" text,
	"title" text,
	"brief" text NOT NULL,
	"target_words" integer NOT NULL,
	"required_source_ids" uuid[] DEFAULT '{}' NOT NULL,
	"markdown" text,
	"source_ids" uuid[] DEFAULT '{}' NOT NULL,
	"word_count" integer,
	"check_markers" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"written_by_run_id" uuid,
	"fact_report" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_sections_status_chk" CHECK ("product_sections"."status" in ('pending','written','fact_checked')),
	CONSTRAINT "product_sections_target_chk" CHECK ("product_sections"."target_words" between 100 and 2500)
);
ALTER TABLE "product_sections" ADD CONSTRAINT "product_sections_component_id_product_components_id_fk" FOREIGN KEY ("component_id") REFERENCES "public"."product_components"("id") ON DELETE no action ON UPDATE no action;
CREATE UNIQUE INDEX "product_sections_component_key_key" ON "product_sections" USING btree ("component_id","section_key");
CREATE TRIGGER product_sections_set_updated_at BEFORE UPDATE ON "product_sections"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE "product_sections" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "pipeline_runs" ADD CONSTRAINT "pipeline_runs_state_chk" CHECK ("pipeline_runs"."state" in ('approved','brand_ready','outline_ready','content_written','fact_checked','designed','product_qa_passed','offer_set','page_published','delivery_tested','creatives_ready','ads_launched','monitoring','scaled','paused','retired','failed','waiting_owner'));
CREATE UNIQUE INDEX "pipeline_runs_live_product_key" ON "pipeline_runs" USING btree ("product_id") WHERE "pipeline_runs"."finished_at" is null;
