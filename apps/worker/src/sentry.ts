import * as Sentry from '@sentry/node';
import { SENTRY_DATA_COLLECTION } from '@autonoma/shared';

let initialised = false;

/** Lazily initialise Sentry inside the task runtime when a DSN is configured. */
export function ensureSentry(): boolean {
  if (initialised) return true;
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: process.env.APP_ENV ?? 'local',
    dataCollection: { ...SENTRY_DATA_COLLECTION, httpBodies: [] },
    tracesSampleRate: 0,
  });
  initialised = true;
  return true;
}

export function captureTaskFailure(taskId: string, error: unknown): void {
  if (!ensureSentry()) return;
  Sentry.withScope((scope) => {
    scope.setTag('task', taskId);
    Sentry.captureException(error);
  });
}
