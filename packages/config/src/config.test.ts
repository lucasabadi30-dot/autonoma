import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CONFIG_DIR,
  agentScopes,
  defaultsAsSettings,
  disclaimersFor,
  loadConfig,
  resolveModel,
} from './index.js';

function copyConfigWith(file: string, edit: (s: string) => string): string {
  const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
  for (const f of readdirSync(CONFIG_DIR).filter((n) => n.endsWith('.yaml'))) {
    const body = readFileSync(join(CONFIG_DIR, f), 'utf8');
    writeFileSync(join(dir, f), f === file ? edit(body) : body);
  }
  return dir;
}

describe('config', () => {
  it('loads and validates every YAML file shipped in the package', () => {
    const cfg = loadConfig();
    expect(cfg.defaults.pricing.main_price_ars).toBe(19900);
    expect(cfg.defaults.budgets.global_daily_cap_ars).toBe(0);
    expect(Object.keys(cfg.agents.agents)).toHaveLength(14);
  });

  it('never configures sampling parameters and sends effort only when set', () => {
    const cfg = loadConfig();
    const raw = readFileSync(join(CONFIG_DIR, 'models.yaml'), 'utf8');
    expect(raw).not.toMatch(/^\s*(temperature|top_p|top_k)\s*:/m);
    expect(resolveModel(cfg.models, 'strategic')).toEqual({
      model: 'claude-opus-5-5',
      effort: 'high',
    });
    expect(resolveModel(cfg.models, 'checker')).toEqual({ model: 'claude-haiku-5-5' });
  });

  it('rejects scoring weights that do not add up to 100', () => {
    const dir = copyConfigWith('scoring.yaml', (s) => s.replace('weight: 20', 'weight: 25'));
    expect(() => loadConfig(dir)).toThrow(/sum to 100/);
  });

  it('rejects a main price outside the allowed range', () => {
    const dir = copyConfigWith('defaults.yaml', (s) =>
      s.replace('main_price_ars: 19900', 'main_price_ars: 99900'),
    );
    expect(() => loadConfig(dir)).toThrow(/outside allowed_main_range_ars/);
  });

  it('rejects agent crons on minute :00', () => {
    const dir = copyConfigWith('agents.yaml', (s) =>
      s.replace(/(['"])10 7 \* \* \*\1/, "'0 7 * * *'"),
    );
    expect(() => loadConfig(dir)).toThrow(/minute :00/);
  });

  it('gives every agent memory_search, alert_raise (except smoke) and its own submit tool', () => {
    const { agents } = loadConfig();
    for (const name of Object.keys(agents.agents)) {
      const scopes = agentScopes(agents, name);
      expect(scopes).toContain('memory_search');
      if (name !== 'smoke') expect(scopes).toContain('alert_raise');
      expect(scopes.at(-1)).toMatch(/_submit_result$/);
    }
    expect(agentScopes(agents, 'smoke')).toEqual(['memory_search', 'echo_submit_result']);
    expect(agentScopes(agents, 'ceo')).toContain('refund_issue');
    expect(agentScopes(agents, 'media-buyer')).not.toContain('refund_issue');
    expect(() => agentScopes(agents, 'nobody')).toThrow(/unknown agent/);
  });

  it('rejects submit tools listed under ops_tools and shared submit tools', () => {
    const listed = copyConfigWith('agents.yaml', (s) =>
      s.replace('ops_tools: [memory_search]', 'ops_tools: [memory_search, echo_submit_result]'),
    );
    expect(() => loadConfig(listed)).toThrow(/must not list submit tools/);
    const shared = copyConfigWith('agents.yaml', (s) =>
      s.replace('submit_tool: ceo_submit_result', 'submit_tool: echo_submit_result'),
    );
    expect(() => loadConfig(shared)).toThrow(/its own submit_tool/);
  });

  it('rejects unknown keys (typos)', () => {
    const dir = copyConfigWith('defaults.yaml', (s) =>
      s.replace('max_downloads: 20', 'max_downloadz: 20'),
    );
    expect(() => loadConfig(dir)).toThrow(/Invalid defaults.yaml/);
  });

  it('flattens defaults into settings rows', () => {
    const rows = defaultsAsSettings(loadConfig().defaults);
    expect(rows.map((r) => r.key)).toContain('governor');
  });

  it('builds disclaimers from risk flags (always first, unknown flags ignored)', () => {
    const { product, scoring } = loadConfig();
    const d = disclaimersFor(product, ['nutrition', 'nutrition', 'not_a_flag']);
    expect(d).toHaveLength(2);
    expect(d[0]).toMatch(/informativo y educativo/);
    expect(d[1]).toMatch(/nutricionista/);
    for (const f of scoring.blocking_risk_flags)
      expect(product.disclaimers.by_flag[f]).toBeTruthy();
  });
});
