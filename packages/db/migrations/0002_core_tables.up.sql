-- Core tables (§6.1–§6.7). Drafted with drizzle-kit from src/schema; edited by hand only via new migrations.
CREATE TABLE "alerts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"severity" text NOT NULL,
	"code" text NOT NULL,
	"message" text NOT NULL,
	"context" jsonb,
	"acknowledged_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alerts_severity_chk" CHECK ("alerts"."severity" in ('info','warn','critical'))
);
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"input" jsonb,
	"output" jsonb,
	"status" text NOT NULL,
	"error" text,
	"idempotency_key" text,
	"correlation_id" text NOT NULL,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "budget_policies" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"scope_id" uuid,
	"period" text NOT NULL,
	"cap_cents" bigint NOT NULL,
	"currency" text DEFAULT 'ARS' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_policies_scope_chk" CHECK ("budget_policies"."scope" in ('global','brand','product','campaign')),
	CONSTRAINT "budget_policies_period_chk" CHECK ("budget_policies"."period" in ('day','month','lifetime')),
	CONSTRAINT "budget_policies_cap_chk" CHECK ("budget_policies"."cap_cents" >= 0)
);
CREATE TABLE "governor_decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"action" text NOT NULL,
	"request" jsonb NOT NULL,
	"verdict" text NOT NULL,
	"reasons" jsonb NOT NULL,
	"policy_snapshot" jsonb NOT NULL,
	"correlation_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "governor_decisions_verdict_chk" CHECK ("governor_decisions"."verdict" in ('allow','deny','allow_with_changes','needs_owner'))
);
CREATE TABLE "human_tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"instructions_md" text NOT NULL,
	"blocking_entity_type" text,
	"blocking_entity_id" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"due_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"done_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "human_tasks_status_chk" CHECK ("human_tasks"."status" in ('open','done','dismissed'))
);
CREATE TABLE "kill_switch" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"engaged" boolean DEFAULT false NOT NULL,
	"reason" text,
	"engaged_at" timestamp with time zone,
	"engaged_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kill_switch_single_row_chk" CHECK ("kill_switch"."id" = 1)
);
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "niches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"parent_niche_id" uuid,
	"description" text,
	"status" text DEFAULT 'candidate' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "niches_slug_unique" UNIQUE("slug")
);
CREATE TABLE "opportunities" (
	"id" uuid PRIMARY KEY NOT NULL,
	"niche_id" uuid,
	"title" text NOT NULL,
	"thesis_md" text NOT NULL,
	"us_evidence" jsonb NOT NULL,
	"ar_evidence" jsonb NOT NULL,
	"proposed_format" jsonb NOT NULL,
	"price_hypothesis_cents" bigint,
	"scores" jsonb NOT NULL,
	"total_score" numeric(5, 2) NOT NULL,
	"risk_flags" text[] DEFAULT '{}' NOT NULL,
	"status" text DEFAULT 'scored' NOT NULL,
	"decided_by" text,
	"decision_reason" text,
	"source_ids" uuid[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "research_findings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"research_run_id" uuid,
	"kind" text NOT NULL,
	"market" text NOT NULL,
	"title" text NOT NULL,
	"data" jsonb NOT NULL,
	"source_ids" uuid[] DEFAULT '{}' NOT NULL,
	"embedding" vector(1024),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "research_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"market" text NOT NULL,
	"status" text NOT NULL,
	"agent_session_id" text,
	"cost_usd_micros" bigint DEFAULT 0,
	"summary_md" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"title" text,
	"publisher" text,
	"retrieved_at" timestamp with time zone NOT NULL,
	"content_hash" text,
	"reliability" text,
	"excerpt" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "assets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_type" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"storage_bucket" text NOT NULL,
	"storage_path" text NOT NULL,
	"bytes" bigint,
	"sha256" text,
	"width" integer,
	"height" integer,
	"duration_ms" integer,
	"generator" jsonb,
	"ai_generated" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'ready' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "brands" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"niche_id" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"domain" text,
	"subdomain" text,
	"identity" jsonb NOT NULL,
	"meta_page_id" text,
	"instagram_user_id" text,
	"meta_pixel_id" text,
	"legal_entity" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "brands_slug_unique" UNIQUE("slug"),
	CONSTRAINT "brands_status_chk" CHECK ("brands"."status" in ('draft','pending_owner_assets','active','paused','retired'))
);
CREATE TABLE "offers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid,
	"name" text NOT NULL,
	"kind" text DEFAULT 'main' NOT NULL,
	"price_cents" bigint NOT NULL,
	"compare_at_cents" bigint,
	"currency" text DEFAULT 'ARS' NOT NULL,
	"includes" uuid[] NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"valid_from" timestamp with time zone,
	"valid_to" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offers_kind_chk" CHECK ("offers"."kind" in ('main','bump','pack','upsell')),
	CONSTRAINT "offers_price_chk" CHECK ("offers"."price_cents" >= 0)
);
CREATE TABLE "pages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"brand_id" uuid,
	"product_id" uuid,
	"path" text NOT NULL,
	"spec" jsonb NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_at" timestamp with time zone,
	"lighthouse" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pages_brand_path_version_uq" UNIQUE("brand_id","path","version"),
	CONSTRAINT "pages_status_chk" CHECK ("pages"."status" in ('draft','published','archived'))
);
CREATE TABLE "product_components" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"is_bonus" boolean DEFAULT false NOT NULL,
	"sort_order" integer NOT NULL,
	"spec" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_components_kind_chk" CHECK ("product_components"."kind" in ('ebook','spreadsheet','calendar','checklist','guide','bonus_ebook','video','audio','template'))
);
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY NOT NULL,
	"opportunity_id" uuid,
	"brand_id" uuid,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"promise" text NOT NULL,
	"audience" jsonb NOT NULL,
	"outline" jsonb,
	"status" text DEFAULT 'planning' NOT NULL,
	"quality_report" jsonb,
	"compliance_report" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_brand_slug_uq" UNIQUE("brand_id","slug"),
	CONSTRAINT "products_status_chk" CHECK ("products"."status" in ('planning','writing','fact_checking','designing','qa','ready','live','paused','retired','failed'))
);
CREATE TABLE "chargebacks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payment_id" uuid,
	"provider_chargeback_id" text,
	"amount_cents" bigint NOT NULL,
	"status" text NOT NULL,
	"raw" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" "citext" NOT NULL,
	"name" text,
	"phone" text,
	"marketing_consent" boolean DEFAULT false NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_email_unique" UNIQUE("email")
);
CREATE TABLE "deliveries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid,
	"token_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"email_message_id" text,
	"sent_at" timestamp with time zone,
	"first_download_at" timestamp with time zone,
	"download_count" integer DEFAULT 0 NOT NULL,
	"max_downloads" integer DEFAULT 20 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deliveries_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "deliveries_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "deliveries_status_chk" CHECK ("deliveries"."status" in ('pending','sent','opened','downloaded','failed','revoked'))
);
CREATE TABLE "download_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"delivery_id" uuid,
	"asset_id" uuid,
	"ip" "inet",
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid,
	"type" text DEFAULT 'C' NOT NULL,
	"point_of_sale" integer NOT NULL,
	"number" bigint,
	"cae" text,
	"cae_due" date,
	"amount_cents" bigint NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"raw_request" jsonb,
	"raw_response" jsonb,
	"pdf_asset_id" uuid,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "invoices_status_chk" CHECK ("invoices"."status" in ('pending','issued','failed','not_required'))
);
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"offer_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"unit_price_cents" bigint NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_items_kind_chk" CHECK ("order_items"."kind" in ('main','bump','pack','upsell'))
);
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"public_code" text NOT NULL,
	"customer_id" uuid,
	"brand_id" uuid,
	"product_id" uuid,
	"amount_cents" bigint NOT NULL,
	"currency" text DEFAULT 'ARS' NOT NULL,
	"bump_offered" boolean DEFAULT false NOT NULL,
	"bump_accepted" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"attribution" jsonb,
	"client_ip" "inet",
	"user_agent" text,
	"consent_snapshot" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_public_code_unique" UNIQUE("public_code"),
	CONSTRAINT "orders_status_chk" CHECK ("orders"."status" in ('created','pending_payment','paid','delivered','refunded','charged_back','cancelled','expired')),
	CONSTRAINT "orders_amount_chk" CHECK ("orders"."amount_cents" >= 0)
);
CREATE TABLE "payment_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"event_id" text,
	"request_id" text,
	"topic" text,
	"resource_id" text,
	"signature_valid" boolean NOT NULL,
	"payload" jsonb NOT NULL,
	"processed_at" timestamp with time zone,
	"process_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_events_provider_request_uq" UNIQUE("provider","request_id")
);
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid,
	"provider" text DEFAULT 'mercadopago' NOT NULL,
	"provider_order_id" text,
	"provider_payment_id" text NOT NULL,
	"status" text NOT NULL,
	"status_detail" text,
	"method_type" text,
	"method_id" text,
	"installments" integer,
	"gross_cents" bigint NOT NULL,
	"fee_cents" bigint,
	"net_cents" bigint,
	"money_release_date" timestamp with time zone,
	"raw" jsonb NOT NULL,
	"last_synced_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_provider_payment_uq" UNIQUE("provider","provider_payment_id")
);
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid,
	"payment_id" uuid,
	"provider_refund_id" text,
	"amount_cents" bigint NOT NULL,
	"reason" text NOT NULL,
	"initiated_by" text NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "regret_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_code" text,
	"email" "citext" NOT NULL,
	"message" text,
	"tracking_code" text NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regret_requests_tracking_code_unique" UNIQUE("tracking_code")
);
CREATE TABLE "ad_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"meta_ad_account_id" text NOT NULL,
	"currency" text NOT NULL,
	"timezone" text NOT NULL,
	"spend_cap_cents" bigint,
	"status" text NOT NULL,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ad_accounts_meta_ad_account_id_unique" UNIQUE("meta_ad_account_id")
);
CREATE TABLE "ad_angles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid,
	"name" text NOT NULL,
	"pain" text,
	"desire" text,
	"promise" text,
	"awareness_stage" text,
	"hypothesis" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "ad_insights_daily" (
	"date" date NOT NULL,
	"meta_ad_id" text NOT NULL,
	"spend_cents" bigint NOT NULL,
	"impressions" bigint,
	"reach" bigint,
	"frequency" numeric,
	"clicks" bigint,
	"link_clicks" bigint,
	"ctr" numeric,
	"cpm_cents" bigint,
	"cpc_cents" bigint,
	"purchases" integer,
	"purchase_value_cents" bigint,
	"add_to_cart" integer,
	"initiate_checkout" integer,
	"video_3s_views" bigint,
	"thruplays" bigint,
	"raw" jsonb NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ad_insights_daily_date_meta_ad_id_pk" PRIMARY KEY("date","meta_ad_id")
);
CREATE TABLE "ads" (
	"id" uuid PRIMARY KEY NOT NULL,
	"adset_id" uuid,
	"creative_id" uuid,
	"meta_ad_id" text,
	"name" text NOT NULL,
	"status_desired" text NOT NULL,
	"status_effective" text,
	"review_feedback" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ads_meta_ad_id_unique" UNIQUE("meta_ad_id")
);
CREATE TABLE "adsets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"campaign_id" uuid,
	"angle_id" uuid,
	"meta_adset_id" text,
	"name" text NOT NULL,
	"targeting" jsonb NOT NULL,
	"optimization" jsonb NOT NULL,
	"status_desired" text NOT NULL,
	"status_effective" text,
	"daily_budget_cents" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "adsets_meta_adset_id_unique" UNIQUE("meta_adset_id")
);
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid,
	"ad_account_id" uuid,
	"meta_campaign_id" text,
	"name" text NOT NULL,
	"objective" text NOT NULL,
	"status_desired" text NOT NULL,
	"status_effective" text,
	"daily_budget_cents" bigint,
	"template" text NOT NULL,
	"launched_at" timestamp with time zone,
	"last_verified_at" timestamp with time zone,
	"verification" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaigns_meta_campaign_id_unique" UNIQUE("meta_campaign_id")
);
CREATE TABLE "creatives" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid,
	"angle_id" uuid,
	"format" text NOT NULL,
	"hook" text,
	"primary_text" text,
	"headline" text,
	"description" text,
	"cta" text,
	"asset_ids" uuid[] NOT NULL,
	"script" jsonb,
	"compliance" jsonb,
	"meta_creative_id" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "spend_ledger" (
	"id" uuid PRIMARY KEY NOT NULL,
	"date" date NOT NULL,
	"scope" text NOT NULL,
	"scope_id" uuid,
	"committed_cents" bigint DEFAULT 0 NOT NULL,
	"actual_cents" bigint DEFAULT 0 NOT NULL,
	"currency" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "cost_entries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"date" date NOT NULL,
	"category" text NOT NULL,
	"vendor" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"currency" text NOT NULL,
	"allocated_to_type" text,
	"allocated_to_id" uuid,
	"source" text NOT NULL,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "fx_rates" (
	"date" date NOT NULL,
	"pair" text NOT NULL,
	"rate" numeric(18, 6) NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fx_rates_date_pair_source_pk" PRIMARY KEY("date","pair","source")
);
CREATE TABLE "tax_rules" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"kind" text NOT NULL,
	"rate" numeric(8, 6),
	"fixed_cents" bigint,
	"applies_to" text NOT NULL,
	"recoverable" boolean DEFAULT false NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_rules_code_unique" UNIQUE("code")
);
CREATE TABLE "agent_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"agent" text NOT NULL,
	"runtime" text NOT NULL,
	"session_id" text,
	"deployment_id" text,
	"trigger" text NOT NULL,
	"input" jsonb NOT NULL,
	"output" jsonb,
	"output_valid" boolean,
	"status" text NOT NULL,
	"input_tokens" bigint,
	"output_tokens" bigint,
	"cache_read_tokens" bigint,
	"web_searches" integer,
	"cost_usd_micros" bigint,
	"runtime_ms" bigint,
	"error" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "decisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"made_by" text NOT NULL,
	"kind" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" uuid,
	"rationale_md" text NOT NULL,
	"inputs" jsonb NOT NULL,
	"expected_outcome" jsonb,
	"review_at" timestamp with time zone,
	"actual_outcome" jsonb,
	"evaluation" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "experiments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid,
	"hypothesis" text NOT NULL,
	"variable" text NOT NULL,
	"variants" jsonb NOT NULL,
	"metric" text NOT NULL,
	"min_sample" jsonb NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"result" jsonb,
	"concluded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "learnings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"scope_id" uuid,
	"statement" text NOT NULL,
	"evidence" jsonb NOT NULL,
	"confidence" numeric(3, 2) NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_by" uuid,
	"embedding" vector(1024),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE TABLE "pipeline_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid,
	"state" text NOT NULL,
	"steps" jsonb NOT NULL,
	"last_error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_retry_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX "audit_log_action_idem_uq" ON "audit_log" USING btree ("action","idempotency_key") WHERE "audit_log"."idempotency_key" is not null;