import {
  additionalFiles,
  additionalPackages,
  aptGet,
  ffmpeg,
  syncEnvVars,
} from '@trigger.dev/build/extensions/core';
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
    // Packages with native parts or files of their own, imported statically: kept installed
    // instead of bundled (ADR-0010).
    external: ['playwright', 'pdfjs-dist', 'exceljs'],
    extensions: [
      additionalFiles({ files: ['./assets/**'] }),
      // Etapa 4 render: Chromium for Paged.js → PDF, LibreOffice headless to recalculate XLSX.
      playwright({ browsers: ['chromium'] }),
      aptGet({ packages: ['libreoffice-calc-nogui'] }),
      // Etapa 9: ad reels (HTML frames → H.264 MP4); sets FFMPEG_PATH.
      ffmpeg(),
      // Read through createRequire at runtime (Paged.js polyfill, OFL font files): the bundler
      // cannot follow them, so the build asks to install them in the image (deploy 2026-12-09).
      additionalPackages({
        packages: [
          'pagedjs@0.4.3',
          '@fontsource/lora@5.3.1',
          '@fontsource/inter@5.3.1',
          '@fontsource/montserrat@5.3.1',
        ],
      }),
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
  // ADR-0012: Shopify Dev Dashboard app (client credentials grant).
  'SHOPIFY_CLIENT_ID',
  'SHOPIFY_CLIENT_SECRET',
  // ADR-0013: seller identity shown in the store policies (kept out of the repo).
  'SELLER_LEGAL_NAME',
  'SELLER_CUIT',
  // ADR-0014: Meta test campaigns + owner alerts by email.
  'META_SYSTEM_USER_TOKEN',
  'META_AD_ACCOUNT_ID',
  'META_APP_SECRET',
  'RESEND_API_KEY',
  'OWNER_EMAIL',
  'HOUSE_DOMAIN',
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
