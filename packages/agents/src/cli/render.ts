import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { loadConfig } from '@autonoma/config';
import { renderAgentProject } from '../render.js';
import { AGENTS_DIR, loadAgentSources } from '../sources.js';
import { cliArgs, out, requireEnv } from './args.js';

// Usage: agents:render -- --env staging --ops-url https://ops.example [--out dir]
const { values, env } = cliArgs({ out: { type: 'string' } });
const opsUrl = (values['ops-url'] as string | undefined) ?? requireEnv('OPS_API_URL');
const outDir = (values.out as string | undefined) ?? join(AGENTS_DIR, 'build', env);
const files = renderAgentProject({
  env,
  opsApiUrl: opsUrl,
  config: loadConfig(),
  sources: loadAgentSources(),
});
// Regenerate everything except the lockfile, which `ant apply` owns.
mkdirSync(outDir, { recursive: true });
for (const entry of readdirSync(outDir))
  if (entry !== 'claude-lock.json') rmSync(join(outDir, entry), { recursive: true, force: true });
for (const [path, content] of files) {
  mkdirSync(dirname(join(outDir, path)), { recursive: true });
  writeFileSync(join(outDir, path), content);
}
out(`rendered ${files.size} files into ${outDir}:\n${[...files.keys()].join('\n')}`);
