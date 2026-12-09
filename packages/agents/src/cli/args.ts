import { parseArgs } from 'node:util';
import { AutonomaEnv } from '../names.js';

/** pnpm 10 forwards the `--` separator to the script: drop it before parsing. */
export function scriptArgv(argv: string[] = process.argv.slice(2)): string[] {
  return argv[0] === '--' ? argv.slice(1) : argv;
}

export function cliArgs(
  extra: Record<string, { type: 'string' | 'boolean' }> = {},
  argv: string[] = scriptArgv(),
) {
  const { values } = parseArgs({
    args: argv,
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
