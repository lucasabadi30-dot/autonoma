// Copies the runtime data the worker reads from disk (config YAML, agent prompts) into
// ./assets so Trigger.dev's additionalFiles extension ships it (ADR-0006). Run before
// `trigger dev` / `trigger deploy`; ./assets is generated and git-ignored.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const assets = fileURLToPath(new URL('../assets/', import.meta.url));
rmSync(assets, { recursive: true, force: true });
mkdirSync(`${assets}config`, { recursive: true });
for (const f of readdirSync(`${root}packages/config`).filter((n) => n.endsWith('.yaml')))
  cpSync(`${root}packages/config/${f}`, `${assets}config/${f}`);
for (const d of ['definitions', 'deployments', 'prompts'])
  cpSync(`${root}agents/${d}`, `${assets}agents/${d}`, { recursive: true });
process.stdout.write(`synced config and agent prompts into ${assets}\n`);
