import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadAgentSources } from '@autonoma/agents';
import { loadConfig } from '@autonoma/config';
import { describe, expect, it } from 'vitest';
import { assetDirs, missingAgentEnv } from './runtime.js';

const workerDir = fileURLToPath(new URL('../../', import.meta.url));

describe('worker agent runtime', () => {
  it('ships config and prompts as assets that load like the originals', () => {
    execFileSync(process.execPath, ['scripts/sync-assets.mjs'], { cwd: workerDir });
    const dirs = assetDirs(workerDir);
    expect(dirs.configDir).toMatch(/assets\/config$/);
    expect(loadConfig(dirs.configDir)).toEqual(loadConfig());
    expect(loadAgentSources(dirs.agentsDir)).toEqual(loadAgentSources());
    expect(assetDirs('/nonexistent')).toEqual({});
  });

  it('reports what is missing before any agent runs', () => {
    expect(missingAgentEnv({})).toEqual(['DATABASE_URL', 'AUTONOMA_ENV', 'ANTHROPIC_API_KEY']);
    expect(
      missingAgentEnv({
        DATABASE_URL: 'x',
        AUTONOMA_ENV: 'staging',
        ANTHROPIC_API_KEY: 'x',
        AGENT_RUNTIME: 'sdk',
      }),
    ).toEqual(['OPS_API_URL', 'OPS_API_TOKEN_SALT']);
  });
});
