-- Etapa 2: agent_runs links Managed Agents sessions 1:1 and records the D5 nudge (ADR-0006).
ALTER TABLE "agent_runs" ADD COLUMN "nudged_at" timestamp with time zone;
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_runtime_chk" CHECK ("agent_runs"."runtime" in ('managed','sdk'));
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_status_chk" CHECK ("agent_runs"."status" in ('running','succeeded','failed','budget_reached','requires_action'));
CREATE UNIQUE INDEX "agent_runs_session_id_key" ON "agent_runs" USING btree ("session_id") WHERE "agent_runs"."session_id" is not null;
CREATE INDEX "agent_runs_agent_created_idx" ON "agent_runs" USING btree ("agent","created_at");
CREATE INDEX "agent_runs_running_idx" ON "agent_runs" USING btree ("status") WHERE "agent_runs"."status" = 'running';
