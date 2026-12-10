import { serve } from '@hono/node-server';
import { createSql } from '@autonoma/db';
import { createLogger } from '@autonoma/shared';
import { shopifyFromEnv } from '@autonoma/integration-shopify';
import { assetStoreFromEnv } from '@autonoma/integration-storage';
import { createApp } from './app.js';
import { initSentry } from './sentry.js';
import { anthropicVerifier, triggerFinalize } from './webhooks/wiring.js';

const log = createLogger('ops-api');
const sentry = initSentry();
const sql = process.env.DATABASE_URL ? createSql() : null;
const tokenSalt = process.env.OPS_API_TOKEN_SALT;
const webhookKey = process.env.ANTHROPIC_WEBHOOK_SIGNING_KEY;
const shopify = shopifyFromEnv(process.env);
const store = assetStoreFromEnv(process.env);
const app = createApp({
  ...(sql ? { checkDb: async () => (await sql`select 1 as ok`).length === 1 } : {}),
  ...(sql && tokenSalt ? { ops: { sql, tokenSalt, log } } : {}),
  ...(sql && webhookKey
    ? {
        anthropicWebhook: {
          sql,
          log,
          verify: anthropicVerifier(webhookKey),
          enqueueFinalize: process.env.TRIGGER_SECRET_KEY ? triggerFinalize : null,
        },
      }
    : {}),
  ...(sql && shopify && store ? { delivery: { sql, shopify, store } } : {}),
});
const port = Number(process.env.PORT ?? 8080);

const server = serve({ fetch: app.fetch, port }, (info) => {
  log.info(
    {
      port: info.port,
      sentry,
      db: Boolean(sql),
      mcp: Boolean(sql && tokenSalt),
      anthropicWebhook: Boolean(sql && webhookKey),
      delivery: Boolean(sql && shopify && store),
    },
    'ops-api listening',
  );
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    if (sql) void sql.end().finally(() => process.exit(0));
    else process.exit(0);
  });
}
