import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import type { z } from 'zod';
import {
  AgentsSchema,
  DefaultsSchema,
  MediaModelsSchema,
  ModelsSchema,
  ProductSchema,
  ScoringSchema,
  type AgentsConfig,
  type Defaults,
  type MediaModels,
  type Models,
  type ProductConfig,
  type Scoring,
} from './schemas.js';

export * from './schemas.js';

/** Directory holding the YAML files (package root). */
export const CONFIG_DIR = fileURLToPath(new URL('..', import.meta.url));

function load<S extends z.ZodType>(file: string, schema: S, dir: string): z.infer<S> {
  const raw: unknown = parse(
    readFileSync(new URL(file, `file://${dir.endsWith('/') ? dir : `${dir}/`}`), 'utf8'),
  );
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new Error(
      `Invalid ${file}: ${result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  }
  return result.data;
}

export interface AppConfig {
  defaults: Defaults;
  models: Models;
  mediaModels: MediaModels;
  agents: AgentsConfig;
  scoring: Scoring;
  product: ProductConfig;
}

export function loadConfig(dir = CONFIG_DIR): AppConfig {
  const cfg: AppConfig = {
    defaults: load('defaults.yaml', DefaultsSchema, dir),
    models: load('models.yaml', ModelsSchema, dir),
    mediaModels: load('media-models.yaml', MediaModelsSchema, dir),
    agents: load('agents.yaml', AgentsSchema, dir),
    scoring: load('scoring.yaml', ScoringSchema, dir),
    product: load('product.yaml', ProductSchema, dir),
  };
  if (cfg.scoring.approval_threshold !== cfg.defaults.scoring.approval_threshold) {
    throw new Error(
      'scoring.yaml approval_threshold differs from defaults.yaml scoring.approval_threshold',
    );
  }
  if (cfg.agents.timezone !== cfg.defaults.agents.timezone) {
    throw new Error('agents.yaml timezone differs from defaults.yaml agents.timezone');
  }
  for (const flag of cfg.scoring.blocking_risk_flags) {
    if (!cfg.product.disclaimers.by_flag[flag]) {
      throw new Error(`product.yaml has no disclaimer for blocking risk flag ${flag}`);
    }
  }
  return cfg;
}

/** §12.4: disclaimers for a product, always-on first, then one per known risk flag. */
export function disclaimersFor(product: ProductConfig, riskFlags: string[]): string[] {
  const out = [product.disclaimers.always.trim()];
  for (const f of [...new Set(riskFlags)]) {
    const d = product.disclaimers.by_flag[f];
    if (d) out.push(d.trim());
  }
  return out;
}

/** Resolve an LLM alias to the request fields the Anthropic adapter may send. */
export function resolveModel(models: Models, alias: 'strategic' | 'writer' | 'checker') {
  const entry = models.llm[alias];
  if (!entry) throw new Error(`Unknown model alias ${alias}`);
  return { model: entry.model, ...(entry.effort ? { effort: entry.effort } : {}) };
}

/** Flatten defaults into settings rows: one key per top-level section. */
export function defaultsAsSettings(defaults: Defaults): { key: string; value: unknown }[] {
  return Object.entries(defaults).map(([key, value]) => ({ key, value }));
}

/** Token scopes for an agent: its Ops API tools plus its submit tool (§7, ADR-0005). */
export function agentScopes(agents: AgentsConfig, agent: string): string[] {
  const def = agents.agents[agent];
  if (!def) throw new Error(`unknown agent ${agent}`);
  return [...def.ops_tools, def.submit_tool];
}
