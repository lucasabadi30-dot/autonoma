DROP INDEX IF EXISTS "opportunities_key_key";
ALTER TABLE "opportunities" DROP CONSTRAINT IF EXISTS "opportunities_status_chk";
ALTER TABLE "opportunities" DROP CONSTRAINT IF EXISTS "opportunities_research_run_id_research_runs_id_fk";
ALTER TABLE "opportunities" DROP COLUMN IF EXISTS "finding_ids";
ALTER TABLE "opportunities" DROP COLUMN IF EXISTS "research_run_id";
ALTER TABLE "opportunities" DROP COLUMN IF EXISTS "key";

DROP INDEX IF EXISTS "research_findings_market_created_idx";
DROP INDEX IF EXISTS "research_findings_run_kind_title_key";
ALTER TABLE "research_findings" DROP CONSTRAINT IF EXISTS "research_findings_kind_chk";
ALTER TABLE "research_findings" DROP CONSTRAINT IF EXISTS "research_findings_market_chk";

DROP INDEX IF EXISTS "sources_url_key";
ALTER TABLE "sources" DROP CONSTRAINT IF EXISTS "sources_reliability_chk";
ALTER TABLE "sources" DROP CONSTRAINT IF EXISTS "sources_verify_status_chk";
ALTER TABLE "sources" DROP COLUMN IF EXISTS "verified_at";
ALTER TABLE "sources" DROP COLUMN IF EXISTS "fetched_title";
ALTER TABLE "sources" DROP COLUMN IF EXISTS "http_status";
ALTER TABLE "sources" DROP COLUMN IF EXISTS "verify_status";

DROP INDEX IF EXISTS "research_runs_run_ref_key";
ALTER TABLE "research_runs" DROP CONSTRAINT IF EXISTS "research_runs_status_chk";
ALTER TABLE "research_runs" DROP CONSTRAINT IF EXISTS "research_runs_kind_chk";
ALTER TABLE "research_runs" DROP CONSTRAINT IF EXISTS "research_runs_market_chk";
ALTER TABLE "research_runs" DROP COLUMN IF EXISTS "agent";
ALTER TABLE "research_runs" DROP COLUMN IF EXISTS "run_ref";
