import { Hono } from 'hono';
import { newCorrelationId } from '@autonoma/shared';
import { BUILD } from './version.js';

export interface HealthDeps {
  /** Returns true when the database answers; omitted when no DB is configured. */
  checkDb?: () => Promise<boolean>;
}

const DB_TIMEOUT_MS = 2_000;

async function withTimeout(p: Promise<boolean>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  try {
    return await Promise.race([p.catch(() => false), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function createApp(deps: HealthDeps = {}) {
  const app = new Hono();

  app.use('*', async (c, next) => {
    const id = c.req.header('x-correlation-id') ?? newCorrelationId();
    c.header('x-correlation-id', id);
    await next();
  });

  app.get('/health', async (c) => {
    const db = deps.checkDb ? await withTimeout(deps.checkDb(), DB_TIMEOUT_MS) : null;
    const ok = db !== false;
    return c.json(
      {
        status: ok ? 'ok' : 'degraded',
        ...BUILD,
        checks: { db: db === null ? 'skipped' : db ? 'ok' : 'fail' },
      },
      ok ? 200 : 503,
    );
  });

  app.notFound((c) => c.json({ error: 'not_found' }, 404));
  return app;
}
