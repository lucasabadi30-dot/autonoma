import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Sql } from 'postgres';
import { newId, newSecretToken } from '@autonoma/shared';
import type { AgentIdentity } from './types.js';

const TOKEN_PREFIX = 'aut_';

/** HMAC-SHA256(salt, token) hex. Only this is stored (ADR-0005). */
export function hashToken(salt: string, token: string): string {
  if (salt.length < 32) throw new Error('OPS_API_TOKEN_SALT must be at least 32 characters');
  return createHmac('sha256', salt).update(token).digest('hex');
}

export function parseBearer(header: string | undefined | null): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return m?.[1] ?? null;
}

export async function verifyAgentToken(
  sql: Sql,
  salt: string,
  token: string,
): Promise<AgentIdentity | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const hash = hashToken(salt, token);
  const rows = await sql<{ id: string; agent: string; scopes: string[]; token_hash: string }[]>`
    select id, agent, scopes, token_hash from agent_tokens
    where token_hash = ${hash} and active`;
  const row = rows[0];
  if (!row) return null;
  // Constant-time confirmation (the lookup itself is by exact hash).
  if (!timingSafeEqual(Buffer.from(row.token_hash), Buffer.from(hash))) return null;
  await sql`update agent_tokens set last_used_at = now()
            where id = ${row.id} and (last_used_at is null or last_used_at < now() - interval '1 minute')`;
  return { agent: row.agent, tokenId: row.id, scopes: row.scopes };
}

/** Issue a token for an agent. Returns the plaintext ONCE; store it in the vault. */
export async function issueAgentToken(
  sql: Sql,
  salt: string,
  agent: string,
  scopes: readonly string[],
  note?: string,
): Promise<{ id: string; token: string }> {
  const token = `${TOKEN_PREFIX}${newSecretToken(32)}`;
  const id = newId();
  await sql`insert into agent_tokens (id, agent, token_hash, scopes, note)
            values (${id}, ${agent}, ${hashToken(salt, token)}, ${[...scopes]}, ${note ?? null})`;
  return { id, token };
}

export async function revokeAgentTokens(sql: Sql, agent: string): Promise<number> {
  const rows = await sql`update agent_tokens set active = false, revoked_at = now()
                         where agent = ${agent} and active returning id`;
  return rows.length;
}
