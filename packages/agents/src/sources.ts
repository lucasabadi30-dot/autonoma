import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';

/** Repository `agents/` directory (from dist/ or src/ alike). */
export const AGENTS_DIR = fileURLToPath(new URL('../../../agents/', import.meta.url));

const DefinitionMeta = z.strictObject({ description: z.string().min(1).max(500) });
const DeploymentMeta = z.strictObject({
  agent: z.string().regex(/^[a-z][a-z-]*$/),
  description: z.string().min(1).max(500),
  /** Picks the agent's cron trigger for this market (agents with one cron per market). */
  market: z.enum(['US', 'AR']).optional(),
});

export interface AgentSources {
  /** §8.4 shared behaviour contract, prepended to every system prompt. */
  policies: string;
  /** Per-agent system prompt bodies, keyed by agent name (file name). */
  definitions: Record<string, { description: string; body: string }>;
  /** Scheduled deployments, keyed by file name; body is the message that starts each run. */
  deployments: Record<
    string,
    { agent: string; description: string; market?: 'US' | 'AR'; message: string }
  >;
}

export function splitFrontmatter(text: string): { meta: unknown; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error('missing YAML frontmatter');
  return { meta: parse(m[1] ?? '') ?? {}, body: (m[2] ?? '').trim() };
}

function mdFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .sort();
}

export function loadAgentSources(dir = AGENTS_DIR): AgentSources {
  const policies = readFileSync(join(dir, 'prompts/shared/policies.md'), 'utf8').trim();
  const definitions: AgentSources['definitions'] = {};
  for (const f of mdFiles(join(dir, 'definitions'))) {
    const { meta, body } = splitFrontmatter(readFileSync(join(dir, 'definitions', f), 'utf8'));
    const parsed = DefinitionMeta.safeParse(meta);
    if (!parsed.success) throw new Error(`agents/definitions/${f}: ${parsed.error.message}`);
    if (!body) throw new Error(`agents/definitions/${f}: empty system prompt`);
    definitions[f.slice(0, -3)] = { description: parsed.data.description, body };
  }
  const deployments: AgentSources['deployments'] = {};
  for (const f of mdFiles(join(dir, 'deployments'))) {
    const { meta, body } = splitFrontmatter(readFileSync(join(dir, 'deployments', f), 'utf8'));
    const parsed = DeploymentMeta.safeParse(meta);
    if (!parsed.success) throw new Error(`agents/deployments/${f}: ${parsed.error.message}`);
    if (!body) throw new Error(`agents/deployments/${f}: empty initial message`);
    deployments[f.slice(0, -3)] = { ...parsed.data, message: body };
  }
  return { policies, definitions, deployments };
}
