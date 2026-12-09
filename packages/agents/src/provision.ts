import type Anthropic from '@anthropic-ai/sdk';
import { agentScopes, type AppConfig } from '@autonoma/config';
import { issueAgentToken, revokeAgentTokens } from '@autonoma/db';
import type { Sql } from 'postgres';
import { opsMcpUrl, vaultDisplayName, type AutonomaEnv } from './names.js';

type Client = Pick<Anthropic, 'beta'>;

export interface ProvisionResult {
  agent: string;
  vaultId: string;
  credentialId: string;
  action: 'created' | 'rotated';
  revokedTokens: number;
}

/**
 * ADR-0002 D9 / ADR-0006: rotate each agent's Ops API token and load it into the agent's vault
 * as a `static_bearer` for the Ops MCP URL. The token exists in plaintext only in this
 * function's memory and in the vault; the database keeps its HMAC. Old tokens are revoked
 * only after the vault holds the new one, so running sessions are not cut mid-run more than
 * necessary.
 */
export async function provisionOpsCredentials(opts: {
  sql: Sql;
  client: Client;
  config: Pick<AppConfig, 'agents'>;
  env: AutonomaEnv;
  opsApiUrl: string;
  tokenSalt: string;
  agents: readonly string[];
}): Promise<ProvisionResult[]> {
  const url = opsMcpUrl(opts.opsApiUrl);
  const vaults = new Map<string, string>();
  for await (const v of opts.client.beta.vaults.list())
    if (v.archived_at === null) vaults.set(v.display_name, v.id);

  const results: ProvisionResult[] = [];
  for (const agent of opts.agents) {
    const vaultId = vaults.get(vaultDisplayName(opts.env, agent));
    if (!vaultId) throw new Error(`no vault for ${agent} in ${opts.env}: run ant apply first`);
    const scopes = agentScopes(opts.config.agents, agent);
    const issued = await issueAgentToken(
      opts.sql,
      opts.tokenSalt,
      agent,
      scopes,
      `vault ${vaultId} (${opts.env})`,
    );
    try {
      let existing: string | null = null;
      for await (const c of opts.client.beta.vaults.credentials.list(vaultId)) {
        if (
          c.archived_at === null &&
          c.auth.type === 'static_bearer' &&
          c.auth.mcp_server_url === url
        )
          existing = c.id;
      }
      let credentialId: string;
      if (existing) {
        await opts.client.beta.vaults.credentials.update(existing, {
          vault_id: vaultId,
          auth: { type: 'static_bearer', token: issued.token },
        });
        credentialId = existing;
      } else {
        const created = await opts.client.beta.vaults.credentials.create(vaultId, {
          display_name: `Ops API (${agent})`,
          auth: { type: 'static_bearer', token: issued.token, mcp_server_url: url },
          metadata: { autonoma_agent: agent, autonoma_env: opts.env },
        });
        credentialId = created.id;
      }
      const revokedTokens = await revokeAgentTokens(opts.sql, agent, [issued.id]);
      results.push({
        agent,
        vaultId,
        credentialId,
        action: existing ? 'rotated' : 'created',
        revokedTokens,
      });
    } catch (e) {
      // The new token never reached the vault: revoke it, keep the previous one working.
      await opts.sql`update agent_tokens set active = false, revoked_at = now() where id = ${issued.id}`;
      throw e;
    }
  }
  return results;
}
