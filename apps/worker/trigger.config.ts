import { additionalFiles } from '@trigger.dev/build/extensions/core';
import { defineConfig } from '@trigger.dev/sdk';

// Trigger.dev v4 (docs/integrations/trigger-dev.md). There is no platform-wide
// max run duration, so set one explicitly (ADR-0003 M3). The project ref is not
// a secret; it comes from the environment so staging/prod can differ.
export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF ?? 'proj_unset',
  dirs: ['./src/trigger'],
  // cwd = build dir in dev and deploy, so ./assets resolves the same everywhere.
  legacyDevProcessCwdBehaviour: false,
  build: { extensions: [additionalFiles({ files: ['./assets/**'] })] },
  maxDuration: 3600,
  logLevel: 'info',
  retries: {
    enabledInDev: false,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 1_000,
      maxTimeoutInMs: 30_000,
      factor: 2,
      randomize: true,
    },
  },
});
