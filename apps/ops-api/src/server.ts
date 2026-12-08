import { serve } from '@hono/node-server';
import { createSql } from '@autonoma/db';
import { createLogger } from '@autonoma/shared';
import { createApp } from './app.js';
import { initSentry } from './sentry.js';

const log = createLogger('ops-api');
const sentry = initSentry();
const sql = process.env.DATABASE_URL ? createSql() : null;
const app = createApp(sql ? { checkDb: async () => (await sql`select 1 as ok`).length === 1 } : {});
const port = Number(process.env.PORT ?? 8080);

const server = serve({ fetch: app.fetch, port }, (info) => {
  log.info({ port: info.port, sentry, db: Boolean(sql) }, 'ops-api listening');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    void sql?.end().finally(() => process.exit(0));
    if (!sql) process.exit(0);
  });
}
