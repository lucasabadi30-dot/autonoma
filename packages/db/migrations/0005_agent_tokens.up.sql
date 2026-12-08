-- ADR-0005: per-agent Ops API tokens (HMAC-SHA256 of the token, never the token).
CREATE TABLE "agent_tokens" (
	"id" uuid PRIMARY KEY NOT NULL,
	"agent" text NOT NULL,
	"token_hash" text NOT NULL,
	"scopes" text[] NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"note" text,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "agent_tokens_revoked_chk" CHECK ("agent_tokens"."active" or "agent_tokens"."revoked_at" is not null)
);
CREATE INDEX "agent_tokens_agent_idx" ON "agent_tokens" ("agent");
CREATE TRIGGER agent_tokens_set_updated_at BEFORE UPDATE ON "agent_tokens"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE "agent_tokens" ENABLE ROW LEVEL SECURITY;
