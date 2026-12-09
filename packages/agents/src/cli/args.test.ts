import { describe, expect, it } from 'vitest';
import { cliArgs, scriptArgv } from './args.js';

describe('cliArgs', () => {
  it('accepts the -- separator that pnpm 10 forwards', () => {
    const argv = scriptArgv(['--', '--env', 'staging', '--ops-url', 'https://ops.example']);
    const { env, values } = cliArgs({}, argv);
    expect(env).toBe('staging');
    expect(values['ops-url']).toBe('https://ops.example');
  });

  it('parses arguments without a separator', () => {
    expect(
      cliArgs({ agent: { type: 'string' } }, ['--env', 'staging', '--agent', 'smoke']).values.agent,
    ).toBe('smoke');
  });
});
