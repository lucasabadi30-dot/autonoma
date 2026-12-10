import { logger, schedules, task, tasks } from '@trigger.dev/sdk';
import { advancePipeline, livePipelines, type AdvanceDeps } from '@autonoma/agents';
import { loadConfig } from '@autonoma/config';
import { assetStoreFromEnv } from '@autonoma/integration-storage';
import { shopifyFromEnv } from '@autonoma/integration-shopify';
import {
  buildProduct,
  publishListing,
  rateProduct,
  recordBuild,
  recordListing,
  recordRubric,
  syncShopLegal,
  type SellerInfo,
  listingImageUrls,
} from '@autonoma/product-build';
import { inspectPdf } from '@autonoma/product-qa';
import { SCHEDULE_TZ } from '@autonoma/shared';
import { buildEbookHtml, launchBrowser, printPdf } from '@autonoma/template-ebook';
import { buildWorkbook, validateXlsx } from '@autonoma/template-sheets';
import { z } from 'zod';
import { agentRuntime, assetDirs, missingAgentEnv } from '../agents/runtime.js';
import type { agentRun } from './agents.js';

/**
 * Etapa 4 product factory (ADR-0010). The pipeline state lives in the database; these tasks
 * only advance it and do the heavy work (render, rubric). Every launch carries an idempotency
 * key from the planner, so a replayed advance (cron, restart) never duplicates work.
 */

const KEY_TTL = '1h';

let config: ReturnType<typeof loadConfig> | null = null;
const appConfig = () => (config ??= loadConfig(assetDirs().configDir));

function advanceDeps(): AdvanceDeps {
  const rt = agentRuntime();
  return {
    sql: rt.deps.sql,
    pricing: appConfig().defaults.pricing,
    options: {
      maxSessionWords: appConfig().product.writing.max_words_per_session,
      maxParallelSessions: 2,
      maxAttempts: 2,
      maxComplianceRounds: 3,
      maxActiveBrands: appConfig().defaults.cadence.max_active_brands,
    },
    hooks: {
      launch: async (request, idempotencyKey) => {
        await tasks.trigger<typeof agentRun>(
          'agent-run',
          {
            agent: request.agent,
            trigger: request.trigger,
            message: request.message,
            input: request.input,
          },
          { idempotencyKey, idempotencyKeyTTL: KEY_TTL },
        );
      },
      render: async (a) => {
        await productRender.trigger(
          { productId: a.productId, pipelineRunId: a.pipelineRunId },
          { idempotencyKey: a.idempotencyKey, idempotencyKeyTTL: KEY_TTL },
        );
      },
      rubric: async (a) => {
        await productRubric.trigger(
          { productId: a.productId, pipelineRunId: a.pipelineRunId },
          { idempotencyKey: a.idempotencyKey, idempotencyKeyTTL: KEY_TTL },
        );
      },
      publish: async (a) => {
        await productPublish.trigger(
          { productId: a.productId, pipelineRunId: a.pipelineRunId },
          { idempotencyKey: a.idempotencyKey, idempotencyKeyTTL: KEY_TTL },
        );
      },
    },
  };
}

/** Advance one pipeline, or every live one. */
export async function advanceProductPipelines(pipelineRunId?: string) {
  const deps = advanceDeps();
  const ids = pipelineRunId ? [pipelineRunId] : await livePipelines(deps.sql);
  const results = [];
  for (const id of ids) {
    try {
      results.push(await advancePipeline(deps, id));
    } catch (e) {
      logger.error('pipeline advance failed', { pipelineRunId: id, error: String(e) });
      results.push({ runId: id, error: String(e) });
    }
  }
  if (results.length) logger.info('product pipelines advanced', { results });
  return results;
}

const AdvancePayload = z.strictObject({ pipelineRunId: z.uuid().optional() });

export const productPipelineAdvance = task({
  id: 'product-pipeline-advance',
  maxDuration: 300,
  run: async (payload: z.infer<typeof AdvancePayload>) => {
    const { pipelineRunId } = AdvancePayload.parse(payload);
    return advanceProductPipelines(pipelineRunId);
  },
});

/** Safety net: picks up finished sessions and renders even if an event was missed; off :00. */
export const productPipelines = schedules.task({
  id: 'product-pipelines',
  cron: { pattern: '3-59/10 * * * *', timezone: SCHEDULE_TZ },
  maxDuration: 300,
  run: async () => {
    const missing = missingAgentEnv(process.env);
    if (missing.length) return { skipped: true, missing };
    return advanceProductPipelines();
  },
});

const ProductPayload = z.strictObject({ productId: z.uuid(), pipelineRunId: z.uuid() });

export const productRender = task({
  id: 'product-render',
  machine: 'medium-1x',
  maxDuration: 900,
  // The pipeline counts render attempts itself (quality_report.deterministic.attempts).
  retry: { maxAttempts: 1 },
  run: async (payload: z.infer<typeof ProductPayload>) => {
    const { productId, pipelineRunId } = ProductPayload.parse(payload);
    const rt = agentRuntime();
    const store = assetStoreFromEnv(process.env);
    if (!store) {
      // Not an attempt: configuration is missing (OWNER_TODO G). The planner asks again later.
      logger.warn('no asset store configured (SUPABASE_SECRET_KEY); render postponed', {
        productId,
      });
      return { skipped: 'no_asset_store' };
    }
    const product = appConfig().product;
    try {
      const report = await buildProduct({ sql: rt.deps.sql, store, product }, productId);
      await recordBuild(rt.deps.sql, productId, { report });
      logger.info('product rendered', {
        productId,
        passed: report.passed,
        reason: report.reason,
        components: report.components.map((c) => ({
          key: c.key,
          passed: c.passed,
          pages: c.pages,
        })),
      });
    } catch (e) {
      await recordBuild(rt.deps.sql, productId, { error: String(e) });
      logger.error('product render failed', { productId, error: String(e) });
    }
    await productPipelineAdvance.trigger({ pipelineRunId });
    return { productId };
  },
});

export const productRubric = task({
  id: 'product-rubric',
  maxDuration: 600,
  retry: { maxAttempts: 1 },
  run: async (payload: z.infer<typeof ProductPayload>) => {
    const { productId, pipelineRunId } = ProductPayload.parse(payload);
    const rt = agentRuntime();
    const cfg = appConfig();
    try {
      const result = await rateProduct(
        { sql: rt.deps.sql, client: rt.client, models: cfg.models, product: cfg.product },
        productId,
      );
      await recordRubric(rt.deps.sql, productId, { result });
      logger.info('product rubric', { productId, passed: result.passed, average: result.average });
    } catch (e) {
      await recordRubric(rt.deps.sql, productId, { error: String(e) });
      logger.error('product rubric failed', { productId, error: String(e) });
    }
    await productPipelineAdvance.trigger({ pipelineRunId });
    return { productId };
  },
});

/** ADR-0012: publish the finished product in the Shopify store (and its Meta catalog). */
export const productPublish = task({
  id: 'product-publish',
  maxDuration: 300,
  retry: { maxAttempts: 1 },
  run: async (payload: z.infer<typeof ProductPayload>) => {
    const { productId, pipelineRunId } = ProductPayload.parse(payload);
    const rt = agentRuntime();
    const shopify = shopifyFromEnv(process.env);
    if (!shopify) {
      // Not an attempt: the owner has not loaded the app credentials yet (OWNER_TODO I).
      await recordListing(rt.deps.sql, productId, {
        skipped: 'waiting for SHOPIFY_CLIENT_ID/SECRET',
      });
      logger.warn('Shopify not configured; listing postponed', { productId });
      return { skipped: 'no_shopify' };
    }
    try {
      await ensureShopLegal(shopify);
      const imageUrls = await storeImages(rt.deps.sql, productId);
      const listing = await publishListing(
        { sql: rt.deps.sql, shopify, product: appConfig().product, imageUrls },
        productId,
      );
      await recordListing(rt.deps.sql, productId, { listing });
      logger.info('product listed in Shopify', { productId, url: listing.onlineStoreUrl });
      // ADR-0014: the test campaign follows the listing (the governor decides if and how much).
      await tasks.trigger(
        'meta-launch-test',
        { productId },
        { idempotencyKey: `launch-${productId}-first` },
      );
    } catch (e) {
      const scope = /access denied.*?`(\w+)`/i.exec(String(e))?.[1];
      if (scope) {
        // Not an attempt: the app lacks a scope the owner has to grant (OWNER_TODO I).
        await recordListing(rt.deps.sql, productId, {
          skipped: `waiting for Shopify scope ${scope}`,
        });
        logger.warn('Shopify scope missing; listing postponed', { productId, scope });
        return { skipped: 'missing_scope', scope };
      }
      await recordListing(rt.deps.sql, productId, { error: String(e) });
      logger.error('Shopify listing failed', { productId, error: String(e) });
    }
    await productPipelineAdvance.trigger({ pipelineRunId });
    return { productId };
  },
});

/** Store image (no AI): best effort, a listing without image beats no listing. */
async function storeImages(sql: AdvanceDeps['sql'], productId: string): Promise<string[]> {
  const store = assetStoreFromEnv(process.env);
  if (!store) return [];
  let browser: Awaited<ReturnType<typeof launchBrowser>> | null = null;
  try {
    return await listingImageUrls(
      { sql, store, browser: async () => (browser ??= await launchBrowser()) },
      productId,
    );
  } catch (e) {
    logger.warn('listing image failed; publishing without it', { productId, error: String(e) });
    return [];
  } finally {
    await (browser as Awaited<ReturnType<typeof launchBrowser>> | null)?.close();
  }
}

/** Store policies + botón de arrepentimiento (ADR-0013); once per worker process. */
let legalSynced = false;
function sellerInfo(): SellerInfo {
  const s = appConfig().defaults.seller;
  // Same public URL the order email's download link uses (OWNER_TODO L).
  const ops = process.env.OPS_API_URL || 'https://ops-api-production-0213bc43.up.railway.app';
  return {
    storeName: s.store_name,
    contactEmail: s.contact_email,
    address: s.address,
    regretWindowDays: s.regret_window_days,
    regretUrl: `${ops.replace(/\/+$/, '')}/arrepentimiento`,
    legalName: process.env.SELLER_LEGAL_NAME || undefined,
    cuit: process.env.SELLER_CUIT || undefined,
  };
}
async function ensureShopLegal(shopify: NonNullable<ReturnType<typeof shopifyFromEnv>>) {
  if (legalSynced) return;
  await syncShopLegal(shopify, sellerInfo());
  legalSynced = true;
}

/** On demand: re-push the legal texts after editing them or the seller data. */
export const shopLegalSync = task({
  id: 'shop-legal-sync',
  maxDuration: 120,
  retry: { maxAttempts: 2 },
  run: async () => {
    const shopify = shopifyFromEnv(process.env);
    if (!shopify) return { skipped: 'no_shopify' };
    legalSynced = false;
    await ensureShopLegal(shopify);
    return { synced: true };
  },
});

/**
 * Deploy check (no database, no storage): Chromium + Paged.js + bundled fonts render a PDF with
 * embedded fonts, and LibreOffice recalculates a workbook. Run after each worker deploy.
 */
export const productRenderSelftest = task({
  id: 'product-render-selftest',
  machine: 'medium-1x',
  maxDuration: 300,
  retry: { maxAttempts: 1 },
  run: async () => {
    const words = Array.from({ length: 700 }, (_, i) => `palabra${i}`).join(' ');
    const html = buildEbookHtml(
      {
        kind: 'ebook',
        title: 'Prueba de render',
        editionLabel: 'Edición de prueba',
        disclaimers: ['Texto de descargo de prueba para el render.'],
        chapters: [
          { title: 'Primero', sections: [{ markdown: words }] },
          { title: 'Segundo', sections: [{ markdown: words }] },
        ],
        sources: [],
      },
      { style: 'clasico' },
    );
    const browser = await launchBrowser();
    let pdf;
    try {
      pdf = await printPdf(html.html, { browser });
    } finally {
      await browser.close();
    }
    const ins = await inspectPdf(pdf.pdf);
    const wb = await buildWorkbook(
      {
        title: 'Prueba',
        instructions: ['Probar.'],
        tables: [
          {
            name: 'Datos',
            title: 'Datos',
            columns: [
              { key: 'a', header: 'A', type: 'integer' },
              { key: 'b', header: 'B', type: 'integer' },
              { key: 'c', header: 'C', type: 'integer', formula: 'A{r}*B{r}' },
            ],
            rows: 5,
            examples: [{ a: 2, b: 3 }],
            totals: [{ key: 'c', fn: 'SUM' }],
          },
        ],
      } as never,
      { brandName: 'Prueba', primary: '#1f3a5f' },
    );
    const xlsx = await validateXlsx(wb.xlsx);
    const result = {
      pdf_pages: ins.pages,
      fonts: ins.fonts.map((f) => `${f.name}${f.embedded ? '' : ' (NOT embedded)'}`),
      render_ms: pdf.renderMs,
      xlsx_ok: xlsx.ok,
      xlsx_formula_cells: xlsx.formulaCells,
    };
    logger.info('render selftest', result);
    const ok =
      ins.pages >= 3 && ins.fonts.every((f) => f.embedded) && xlsx.ok && xlsx.formulaCells > 0;
    if (!ok) throw new Error(`render selftest failed: ${JSON.stringify(result)}`);
    return result;
  },
});
