import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import {
  AutonomaEnv,
  createResolver,
  loadAgentSources,
  type AgentSources,
  type ManagedPort,
  type ResourceResolver,
  type RunsDeps,
} from '@autonoma/agents';
import { loadConfig } from '@autonoma/config';
import { createSql } from '@autonoma/db';
import { ManagedAgentRunner } from '@autonoma/integration-anthropic';
import { createLogger } from '@autonoma/shared';

/** Where the bundled worker finds config YAML and prompts (scripts/sync-assets.mjs). */
export function assetDirs(cwd = process.cwd()): { configDir?: string; agentsDir?: string } {
  const assets = join(cwd, 'assets');
  return existsSync(join(assets, 'config'))
    ? { configDir: join(assets, 'config'), agentsDir: join(assets, 'agents') }
    : {};
}

export type AgentRuntimeName = 'managed' | 'sdk';

export interface AgentRuntime {
  deps: RunsDeps;
  runtime: AgentRuntimeName;
  client: Anthropic;
  managed: ManagedPort;
  resolver: ResourceResolver;
  sources: AgentSources;
  opsApiUrl: string | undefined;
  tokenSalt: string | undefined;
}

/** Names of the variables that are missing for agents to run here (empty = ready). */
export function missingAgentEnv(env: NodeJS.ProcessEnv): string[] {
  const need = ['DATABASE_URL', 'AUTONOMA_ENV', 'ANTHROPIC_API_KEY'];
  if ((env.AGENT_RUNTIME ?? 'managed') === 'sdk') need.push('OPS_API_URL', 'OPS_API_TOKEN_SALT');
  return need.filter((k) => !env[k]);
}

let cached: AgentRuntime | null = null;

/** Lazily built once per worker process. Throws if the environment is incomplete. */
export function agentRuntime(env: NodeJS.ProcessEnv = process.env): AgentRuntime {
  if (cached) return cached;
  const missing = missingAgentEnv(env);
  if (missing.length > 0) throw new Error(`agents not configured: missing ${missing.join(', ')}`);
  const dirs = assetDirs();
  const config = loadConfig(dirs.configDir);
  const sources = loadAgentSources(dirs.agentsDir);
  const autonomaEnv = AutonomaEnv.parse(env.AUTONOMA_ENV);
  const client = new Anthropic();
  const web = new Set(
    Object.entries(config.agents.agents)
      .filter(([, d]) => d.web !== false)
      .map(([n]) => n),
  );
  cached = {
    deps: {
      sql: createSql(env.DATABASE_URL),
      env: autonomaEnv,
      config,
      log: createLogger('worker-agents'),
    },
    runtime: env.AGENT_RUNTIME === 'sdk' ? 'sdk' : 'managed',
    client,
    managed: new ManagedAgentRunner(client),
    resolver: createResolver(client, autonomaEnv, web),
    sources,
    opsApiUrl: env.OPS_API_URL,
    tokenSalt: env.OPS_API_TOKEN_SALT,
  };
  return cached;
}
