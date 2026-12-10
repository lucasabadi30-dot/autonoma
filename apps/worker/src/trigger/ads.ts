import { logger, schedules, task } from '@trigger.dev/sdk';
import { governorWatch, launchTest, policyFromConfig, type LaunchResult } from '@autonoma/ads';
import { loadConfig } from '@autonoma/config';
import { mailerFromEnv } from '@autonoma/integration-email';
import { marketingApiFromEnv } from '@autonoma/integration-meta';
import { assetStoreFromEnv } from '@autonoma/integration-storage';
import { ensureAdCreatives, ensureAdReels } from '@autonoma/product-build';
import { newId, SCHEDULE_TZ } from '@autonoma/shared';
import { launchBrowser } from '@autonoma/template-ebook';
import { z } from 'zod';
import { agentRuntime, assetDirs } from '../agents/runtime.js';

/**
 * Etapa 9 (ADR-0014): test campaigns in the house ad account, bounded by the governor. The owner
 * delegated launching (2026-12-10: "quiero que vos hagas, publiques y vendas") within USD 20/day.
 */
let config: ReturnType<typeof loadConfig> | null = null;
const appConfig = () => (config ??= loadConfig(assetDirs().configDir));

async function pageOk(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
    return res.status === 200;
  } catch {
    return false;
  }
}

/** One alert (and one email) per problem per day: never a retry loop against Meta. */
async function alertOnce(code: string, message: string, context: unknown): Promise<void> {
  const sql = agentRuntime().deps.sql;
  const [recent] = await sql`
    select 1 from alerts where code = ${code} and acknowledged_at is null
      and created_at > now() - interval '24 hours' limit 1`;
  if (recent) return;
  await sql`insert into alerts (id, severity, code, message, context)
            values (${newId()}, 'critical', ${code}, ${message.slice(0, 1000)}, ${sql.json(context as never)})`;
  const mailer = mailerFromEnv(process.env);
  const to = process.env.OWNER_EMAIL;
  if (mailer && to)
    await mailer
      .send({
        to,
        subject: `[Dumo] Anuncios frenados: ${code}`,
        text: `${message}\n\nEl sistema no reintenta en loop: vuelve a probar solo en el próximo ciclo.`,
      })
      .catch((e) => logger.warn('alert email failed', { error: String(e) }));
}

export const metaLaunchTest = task({
  id: 'meta-launch-test',
  maxDuration: 1800,
  retry: { maxAttempts: 1 },
  queue: { concurrencyLimit: 1 },
  run: async (
    payload: { productId: string },
    { ctx },
  ): Promise<LaunchResult | { skipped: string }> => {
    const { productId } = z.object({ productId: z.uuid() }).parse(payload);
    const meta = marketingApiFromEnv(process.env);
    const store = assetStoreFromEnv(process.env);
    const d = appConfig().defaults;
    if (!meta || !store) return { skipped: 'meta or storage not configured' };
    if (!d.seller.meta_page_id || !d.seller.meta_pixel_id)
      return { skipped: 'page/pixel not configured' };
    const sql = agentRuntime().deps.sql;
    let browser: Awaited<ReturnType<typeof launchBrowser>> | null = null;
    try {
      const r = await launchTest(
        {
          sql,
          meta,
          store,
          policy: policyFromConfig(d),
          metaAdAccountId: meta.account.replace(/^act_/, ''),
          pageId: d.seller.meta_page_id,
          pixelId: d.seller.meta_pixel_id,
          country: d.ads.country,
          minAge: d.ads.min_age,
          campaignDailyBudgetCents: BigInt(Math.round(d.ads.campaign_daily_budget_usd * 100)),
          creatives: (id) =>
            ensureAdCreatives(
              { sql, store, browser: async () => (browser ??= await launchBrowser()) },
              id,
            ),
          // 9:16 reels rendered by code (HTML → MP4 with ffmpeg); best effort.
          reels: (id) =>
            ensureAdReels(
              {
                sql,
                store,
                browser: async () => (browser ??= await launchBrowser()),
                domain: d.seller.store_domain,
              },
              id,
            ),
          log: (msg, c) => logger.warn(msg, c),
          pageOk,
          correlationId: ctx.run.id,
        },
        productId,
      );
      logger.info('meta launch', {
        productId,
        result: JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
      });
      if (r.status === 'blocked')
        await alertOnce(`meta_${r.kind}`, `No pude lanzar la campaña del producto: ${r.reason}`, {
          productId,
        });
      return r;
    } finally {
      await (browser as Awaited<ReturnType<typeof launchBrowser>> | null)?.close();
    }
  },
});

/** Every 2 h: launch the next published product without a test campaign (one per run, §11.4). */
export const metaLaunchPending = schedules.task({
  id: 'meta-launch-pending',
  cron: { pattern: '23 */2 * * *', timezone: SCHEDULE_TZ },
  maxDuration: 120,
  run: async () => {
    if (!marketingApiFromEnv(process.env)) return { skipped: 'meta not configured' };
    const sql = agentRuntime().deps.sql;
    const [next] = await sql<{ id: string }[]>`
      select p.id from products p
      where exists (select 1 from pages g where g.product_id = p.id and g.status = 'published')
        and not exists (select 1 from campaigns c where c.product_id = p.id and c.template = 'test_static_v1')
      order by p.created_at limit 1`;
    if (!next) return { idle: true };
    await metaLaunchTest.trigger(
      { productId: next.id },
      { idempotencyKey: `launch-${next.id}-${new Date().toISOString().slice(0, 13)}` },
    );
    return { triggered: next.id };
  },
});

/** Hourly: sync spend, automatic cuts, kill switch (§11.3). */
export const governorWatchTask = schedules.task({
  id: 'governor-watch',
  cron: { pattern: '17 * * * *', timezone: SCHEDULE_TZ },
  maxDuration: 300,
  run: async (_p, { ctx }) => {
    const meta = marketingApiFromEnv(process.env);
    if (!meta) return { skipped: 'meta not configured' };
    const sql = agentRuntime().deps.sql;
    try {
      const r = await governorWatch({
        sql,
        meta,
        policy: policyFromConfig(appConfig().defaults),
        correlationId: ctx.run.id,
      });
      if (r.accountStatus !== 1)
        await alertOnce(
          'meta_account_restricted',
          `La cuenta publicitaria está en estado ${r.accountStatus}: pausé todo.`,
          r,
        );
      return JSON.parse(
        JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
      ) as unknown;
    } catch (e) {
      logger.error('governor-watch failed', { error: String(e) });
      throw e;
    }
  },
});
