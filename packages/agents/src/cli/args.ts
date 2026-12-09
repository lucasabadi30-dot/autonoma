import { parseArgs } from 'node:util';
import { AutonomaEnv } from '../names.js';

export function cliArgs(extra: Record<string, { type: 'string' | 'boolean' }> = {}) {
  const { values } = parseArgs({
    options: { env: { type: 'string' }, 'ops-url': { type: 'string' }, ...extra },
    allowPositionals: false,
  });
  const env = AutonomaEnv.parse(values.env ?? process.env.AUTONOMA_ENV);
  return { values: values as Record<string, string | boolean | undefined>, env };
}

export function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

/** CLI output (stdout). Never pass secrets here. */
export function out(line: string): void {
  process.stdout.write(`${line}\n`);
}
