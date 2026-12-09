import { additionalFiles, aptGet, syncEnvVars } from '@trigger.dev/build/extensions/core';
import { playwright } from '@trigger.dev/build/extensions/playwright';
import { defineConfig } from '@trigger.dev/sdk';

// Trigger.dev v4 (docs/integrations/trigger-dev.md). There is no platform-wide
// max run duration, so set one explicitly (ADR-0003 M3). The project ref is not
// a secret; it comes from the environment so staging/prod can differ.
export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF ?? 'proj_unset',
  dirs: ['./src/trigger'],
  // cwd = build dir in dev and deploy, so ./assets resolves the same everywhere.
  legacyDevProcessCwdBehaviour: false,
  build: {
    // Packages that read their own files at runtime (Paged.js polyfill, font files, pdf.js
    // worker) or ship binaries stay installed instead of bundled (ADR-0010).
    external: [
      'playwright',
      'pagedjs',
      '@fontsource/lora',
      '@fontsource/inter',
      '@fontsource/montserrat',
      'pdfjs-dist',
      'exceljs',
    ],
    extensions: [
      additionalFiles({ files: ['./assets/**'] }),
      // Etapa 4 render: Chromium for Paged.js → PDF, LibreOffice headless to recalculate XLSX.
      playwright({ browsers: ['chromium'] }),
      aptGet({ packages: ['libreoffice-calc-nogui'] }),
      // CI only (TRIGGER_SYNC_ENV=1): push the runtime env from GitHub secrets
      // into the Trigger.dev environment being deployed (ADR-0008).
      syncEnvVars(() => workerEnvFromCi()),
    ],
  },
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

const PLAIN_VARS = [
  'APP_ENV',
  'AUTONOMA_ENV',
  'AGENT_RUNTIME',
  'OPS_API_URL',
  'SENTRY_DSN',
  'LOG_LEVEL',
];
const SECRET_VARS = [
  'DATABASE_URL',
  'ANTHROPIC_API_KEY',
  'OPS_API_TOKEN_SALT',
  'SUPABASE_SECRET_KEY',
];

function workerEnvFromCi(): { name: string; value: string; isSecret?: boolean }[] {
  if (process.env.TRIGGER_SYNC_ENV !== '1') return [];
  const pick = (names: string[], isSecret: boolean) =>
    names.flatMap((name) => {
      const value = process.env[name];
      return value ? [{ name, value, ...(isSecret ? { isSecret } : {}) }] : [];
    });
  return [...pick(PLAIN_VARS, false), ...pick(SECRET_VARS, true)];
}
