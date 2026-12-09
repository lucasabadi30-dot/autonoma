import Anthropic from '@anthropic-ai/sdk';
import { cliArgs, out } from './args.js';

// Usage: agents:archive -- --env staging --ids env_...,vlt_...
// Archives orphaned environments/vaults (created by an ant apply whose
// claude-lock.json was lost). Only resources named for this AUTÓNOMA env.
// Archiving is irreversible: a vault loses its credentials.
const { values, env } = cliArgs({ ids: { type: 'string' } });
const ids = String(values.ids ?? '')
  .split(/[\s,]+/)
  .filter(Boolean);
if (ids.length === 0) throw new Error('--ids is required');
const prefix = `autonoma-${env}`;
const client = new Anthropic();

for (const id of ids) {
  if (id.startsWith('env_')) {
    const e = await client.beta.environments.retrieve(id);
    if (!e.name.startsWith(prefix)) throw new Error(`${id} (${e.name}) is not an ${env} resource`);
    if (!e.archived_at) await client.beta.environments.archive(id);
    out(`archived environment ${id} (${e.name})`);
  } else if (id.startsWith('vlt_')) {
    const v = await client.beta.vaults.retrieve(id);
    if (!v.display_name.startsWith(prefix))
      throw new Error(`${id} (${v.display_name}) is not an ${env} resource`);
    if (!v.archived_at) await client.beta.vaults.archive(id);
    out(`archived vault ${id} (${v.display_name})`);
  } else {
    throw new Error(`unsupported id ${id}: only env_ and vlt_`);
  }
}
