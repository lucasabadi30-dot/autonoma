import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { agentScopes, loadConfig } from '@autonoma/config';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ALL_TOOLS } from './index.js';

const SCHEMAS_DIR = fileURLToPath(new URL('../../../../../agents/schemas/', import.meta.url));

describe('tool catalog', () => {
  const { agents } = loadConfig();
  const scoped = new Set(Object.keys(agents.agents).flatMap((a) => agentScopes(agents, a)));

  it('only implements tools that some agent is allowed to call (§7.2)', () => {
    for (const t of ALL_TOOLS) expect(scoped, t.name).toContain(t.name);
  });

  it('keeps agents/schemas/<submit tool>.json in sync with the zod input (UPDATE_SCHEMAS=1 rewrites)', () => {
    const submits = ALL_TOOLS.filter((t) => t.name.endsWith('_submit_result'));
    expect(submits.length).toBeGreaterThanOrEqual(2);
    for (const t of submits) {
      const file = `${SCHEMAS_DIR}${t.name}.json`;
      const expected = `${JSON.stringify(z.toJSONSchema(t.input, { io: 'input' }), null, 2)}\n`;
      if (process.env.UPDATE_SCHEMAS === '1') writeFileSync(file, expected);
      expect(existsSync(file), `${file} missing; run with UPDATE_SCHEMAS=1`).toBe(true);
      expect(readFileSync(file, 'utf8')).toBe(expected);
    }
  });
});
