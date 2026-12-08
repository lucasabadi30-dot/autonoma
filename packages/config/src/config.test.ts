import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONFIG_DIR, defaultsAsSettings, loadConfig, resolveModel } from './index.js';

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
    expect(Object.keys(cfg.agents.agents)).toHaveLength(13);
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
});
