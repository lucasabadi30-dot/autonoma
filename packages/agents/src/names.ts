import { z } from 'zod';

export const AutonomaEnv = z.enum(['staging', 'production']);
export type AutonomaEnv = z.infer<typeof AutonomaEnv>;

const PREFIX = 'autonoma';

/** Managed Agents resource name for an agent of an environment, e.g. `autonoma-staging-smoke`. */
export function agentResourceName(env: AutonomaEnv, agent: string): string {
  return `${PREFIX}-${env}-${agent}`;
}

/** Inverse of agentResourceName; null for sessions that are not ours (or another environment's). */
export function parseAgentResourceName(
  name: string | null | undefined,
): { env: AutonomaEnv; agent: string } | null {
  if (!name) return null;
  const m = /^autonoma-(staging|production)-([a-z][a-z-]*)$/.exec(name);
  if (!m) return null;
  return { env: m[1] as AutonomaEnv, agent: m[2] as string };
}

export function environmentResourceName(env: AutonomaEnv, kind: EnvironmentKind): string {
  return `${PREFIX}-${env}-${kind}`;
}

export function vaultDisplayName(env: AutonomaEnv, agent: string): string {
  return `${PREFIX}-${env} ops token: ${agent}`;
}

/** cloud-default: network limited to the Ops API host. cloud-web: for agents with web tools. */
export type EnvironmentKind = 'cloud-default' | 'cloud-web';

/** The Ops API MCP endpoint for a base URL (https only, except localhost for tests). */
export function opsMcpUrl(opsApiUrl: string): string {
  const u = new URL(opsApiUrl);
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !local) throw new Error('the Ops API URL must use https');
  u.pathname = `${u.pathname.replace(/\/+$/, '')}/mcp`;
  u.search = '';
  u.hash = '';
  return u.toString();
}
