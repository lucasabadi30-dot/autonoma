-- Etapa 3: research engine (ADR-0009). Idempotent run refs, source verification, opportunity keys.
ALTER TABLE "research_runs" ADD COLUMN "run_ref" text;
ALTER TABLE "research_runs" ADD COLUMN "agent" text;
ALTER TABLE "research_runs" ADD CONSTRAINT "research_runs_market_chk" CHECK ("research_runs"."market" in ('US','AR'));
ALTER TABLE "research_runs" ADD CONSTRAINT "research_runs_kind_chk" CHECK ("research_runs"."kind" in ('trend_scan','niche_deep_dive','competitor_scan','ad_scan'));
ALTER TABLE "research_runs" ADD CONSTRAINT "research_runs_status_chk" CHECK ("research_runs"."status" in ('running','completed','failed'));
CREATE UNIQUE INDEX "research_runs_run_ref_key" ON "research_runs" USING btree ("run_ref") WHERE "research_runs"."run_ref" is not null;

ALTER TABLE "sources" ADD COLUMN "verify_status" text;
ALTER TABLE "sources" ADD COLUMN "http_status" integer;
ALTER TABLE "sources" ADD COLUMN "fetched_title" text;
ALTER TABLE "sources" ADD COLUMN "verified_at" timestamp with time zone;
ALTER TABLE "sources" ADD CONSTRAINT "sources_verify_status_chk" CHECK ("sources"."verify_status" in ('verified','title_mismatch','unreachable','blocked','invalid'));
ALTER TABLE "sources" ADD CONSTRAINT "sources_reliability_chk" CHECK ("sources"."reliability" in ('official','reputable','unknown'));
CREATE UNIQUE INDEX "sources_url_key" ON "sources" USING btree ("url");

ALTER TABLE "research_findings" ADD CONSTRAINT "research_findings_market_chk" CHECK ("research_findings"."market" in ('US','AR'));
ALTER TABLE "research_findings" ADD CONSTRAINT "research_findings_kind_chk" CHECK ("research_findings"."kind" in ('trend','product_seen','pain_point','price_point','ad_pattern','competitor'));
CREATE UNIQUE INDEX "research_findings_run_kind_title_key" ON "research_findings" USING btree ("research_run_id","kind","title");
CREATE INDEX "research_findings_market_created_idx" ON "research_findings" USING btree ("market","created_at");

ALTER TABLE "opportunities" ADD COLUMN "key" text;
ALTER TABLE "opportunities" ADD COLUMN "research_run_id" uuid;
ALTER TABLE "opportunities" ADD COLUMN "finding_ids" uuid[] DEFAULT '{}' NOT NULL;
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_research_run_id_research_runs_id_fk" FOREIGN KEY ("research_run_id") REFERENCES "public"."research_runs"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_status_chk" CHECK ("opportunities"."status" in ('scored','approved','rejected','in_production','launched','archived'));
CREATE UNIQUE INDEX "opportunities_key_key" ON "opportunities" USING btree ("key") WHERE "opportunities"."key" is not null;
