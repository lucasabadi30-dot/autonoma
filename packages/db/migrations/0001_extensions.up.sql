-- Extensions required by the data model (§6). On Supabase they may already
-- exist in the "extensions" schema; IF NOT EXISTS makes this a no-op there.
create extension if not exists pgcrypto;
create extension if not exists citext;
create extension if not exists vector;
