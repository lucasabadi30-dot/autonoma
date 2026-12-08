import * as Sentry from '@sentry/node';
import { SENTRY_DATA_COLLECTION } from '@autonoma/shared';
import { BUILD } from './version.js';

/** Initialise Sentry only when a DSN is configured (never in tests/local by default). */
export function initSentry(): boolean {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: BUILD.env,
    release: BUILD.commit,
    dataCollection: { ...SENTRY_DATA_COLLECTION, httpBodies: [] },
    tracesSampleRate: 0.1,
  });
  return true;
}
