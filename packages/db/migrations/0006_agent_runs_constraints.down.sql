DROP INDEX IF EXISTS "agent_runs_running_idx";
DROP INDEX IF EXISTS "agent_runs_agent_created_idx";
DROP INDEX IF EXISTS "agent_runs_session_id_key";
ALTER TABLE "agent_runs" DROP CONSTRAINT IF EXISTS "agent_runs_status_chk";
ALTER TABLE "agent_runs" DROP CONSTRAINT IF EXISTS "agent_runs_runtime_chk";
ALTER TABLE "agent_runs" DROP COLUMN IF EXISTS "nudged_at";
