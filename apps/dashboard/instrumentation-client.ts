import * as Sentry from '@sentry/nextjs';
import { SENTRY_DATA_COLLECTION } from '@autonoma/shared/sentry';

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    dataCollection: { ...SENTRY_DATA_COLLECTION, httpBodies: [] },
    tracesSampleRate: 0,
  });
}
