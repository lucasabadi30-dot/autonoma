import Anthropic from '@anthropic-ai/sdk';
import { loadConfig } from '@autonoma/config';
import { createSql } from '@autonoma/db';
import { provisionOpsCredentials } from '../provision.js';
import { loadAgentSources } from '../sources.js';
import { cliArgs, out, requireEnv } from './args.js';

// Usage: agents:provision -- --env staging --ops-url https://ops.example [--agent smoke]
// Needs DATABASE_URL, OPS_API_TOKEN_SALT, ANTHROPIC_API_KEY. Never prints a token.
const { values, env } = cliArgs({ agent: { type: 'string' } });
const opsUrl = (values['ops-url'] as string | undefined) ?? requireEnv('OPS_API_URL');
const sql = createSql(requireEnv('DATABASE_URL'));
try {
  const agents = values.agent
    ? [values.agent as string]
    : Object.keys(loadAgentSources().definitions).sort();
  const results = await provisionOpsCredentials({
    sql,
    client: new Anthropic(),
    config: loadConfig(),
    env,
    opsApiUrl: opsUrl,
    tokenSalt: requireEnv('OPS_API_TOKEN_SALT'),
    agents,
  });
  for (const r of results)
    out(
      `${r.agent}: credential ${r.action} (${r.credentialId}) in vault ${r.vaultId}; revoked ${r.revokedTokens} old token(s)`,
    );
} finally {
  await sql.end();
}
