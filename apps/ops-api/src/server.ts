import { serve } from '@hono/node-server';
import { createSql } from '@autonoma/db';
import { createLogger } from '@autonoma/shared';
import { shopifyFromEnv } from '@autonoma/integration-shopify';
import { assetStoreFromEnv } from '@autonoma/integration-storage';
import { mailerFromEnv } from '@autonoma/integration-email';
import { loadConfig } from '@autonoma/config';
import { regretNotifier } from './regret/notify.js';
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
const mailer = mailerFromEnv(process.env);
const seller = loadConfig().defaults.seller;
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
  ...(sql
    ? {
        regret: {
          sql,
          ...(mailer
            ? { notify: regretNotifier(mailer, seller.contact_email, process.env.OWNER_EMAIL) }
            : {}),
        },
      }
    : {}),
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
      regretMail: Boolean(mailer),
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
