import type Anthropic from '@anthropic-ai/sdk';
import {
  agentResourceName,
  environmentResourceName,
  vaultDisplayName,
  type AutonomaEnv,
} from './names.js';
import type { ResourceResolver } from './runs.js';

type Client = Pick<Anthropic, 'beta'>;

async function findOne<T extends { archived_at: string | null }>(
  items: AsyncIterable<T>,
  match: (item: T) => boolean,
  what: string,
): Promise<T> {
  const found: T[] = [];
  for await (const item of items) if (item.archived_at === null && match(item)) found.push(item);
  if (found.length !== 1)
    throw new Error(`expected exactly one active ${what}, found ${found.length} (run ant apply)`);
  return found[0] as T;
}

/**
 * Resolves the IDs `ant apply` created, by the names the renderer gave them (ADR-0006), so the
 * worker needs no lockfile at runtime. Cached per process; call `clear()` after an apply.
 */
export function createResolver(
  client: Client,
  env: AutonomaEnv,
  webAgents: ReadonlySet<string> = new Set(),
): ResourceResolver & { clear(): void } {
  const cache = new Map<string, { agentId: string; environmentId: string; vaultId: string }>();
  return {
    clear: () => cache.clear(),
    async resolve(agent) {
      const hit = cache.get(agent);
      if (hit) return hit;
      const [a, e, v] = await Promise.all([
        findOne(
          client.beta.agents.list(),
          (x) => x.name === agentResourceName(env, agent),
          `agent ${agentResourceName(env, agent)}`,
        ),
        findOne(
          client.beta.environments.list(),
          (x) =>
            x.name ===
            environmentResourceName(env, webAgents.has(agent) ? 'cloud-web' : 'cloud-default'),
          'environment',
        ),
        findOne(
          client.beta.vaults.list(),
          (x) => x.display_name === vaultDisplayName(env, agent),
          `vault for ${agent}`,
        ),
      ]);
      const ids = { agentId: a.id, environmentId: e.id, vaultId: v.id };
      cache.set(agent, ids);
      return ids;
    },
  };
}
