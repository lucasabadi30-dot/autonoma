import { Hono } from 'hono';
import type { Logger } from 'pino';
import type { Sql } from 'postgres';
import { newCorrelationId } from '@autonoma/shared';
import { parseBearer, verifyAgentToken } from './ops/auth.js';
import { createOpsMcpHandler, toAuthInfo } from './mcp/handler.js';
import { toolMap } from './ops/tools/index.js';
import { defaultServices, type ToolServices } from './ops/services.js';
import type { ToolDef } from './ops/types.js';
import { BUILD } from './version.js';
import { handleAnthropicWebhook, type AnthropicWebhookDeps } from './webhooks/anthropic.js';
import { page, shopifyDownload, type DownloadDeps } from './delivery/shopify-download.js';
import { regretForm, submitRegret, type RegretDeps } from './regret/regret.js';

export interface AppDeps {
  /** Returns true when the database answers; omitted when no DB is configured. */
  checkDb?: () => Promise<boolean>;
  /** Ops API (MCP). Omitted → /mcp answers 503. */
  ops?: {
    sql: Sql;
    tokenSalt: string;
    log: Logger;
    tools?: readonly ToolDef[];
    services?: ToolServices;
  };
  /** Managed Agents webhooks. Omitted → 503 (the signing key is not configured). */
  anthropicWebhook?: AnthropicWebhookDeps;
  /** Download page linked from Shopify's order email (ADR-0012). Omitted → 503. */
  delivery?: DownloadDeps;
  /** Botón de arrepentimiento (Res. SCI 424/2020). Omitted → 503. */
  regret?: RegretDeps;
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

type Env = { Variables: { correlationId: string } };

export function createApp(deps: AppDeps = {}) {
  const app = new Hono<Env>();

  app.use('*', async (c, next) => {
    const id = c.req.header('x-correlation-id') ?? newCorrelationId();
    c.set('correlationId', id);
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

  if (deps.ops) {
    const ops = deps.ops;
    const mcp = createOpsMcpHandler({
      sql: ops.sql,
      log: ops.log,
      tools: toolMap(ops.tools),
      services: ops.services ?? defaultServices(),
    });
    app.all('/mcp', async (c) => {
      const token = parseBearer(c.req.header('authorization'));
      const identity = token ? await verifyAgentToken(ops.sql, ops.tokenSalt, token) : null;
      if (!identity) {
        c.header('www-authenticate', 'Bearer realm="autonoma-ops"');
        return c.json({ error: 'unauthorized' }, 401);
      }
      return mcp.fetch(c.req.raw, { authInfo: toAuthInfo(identity, c.get('correlationId')) });
    });
  } else {
    app.all('/mcp', (c) => c.json({ error: 'ops_api_not_configured' }, 503));
  }

  app.post('/internal/anthropic/webhook', async (c) => {
    if (!deps.anthropicWebhook) return c.json({ error: 'webhook_not_configured' }, 503);
    const body = await c.req.text();
    const headers: Record<string, string> = {};
    c.req.raw.headers.forEach((v, k) => {
      headers[k] = v;
    });
    const res = await handleAnthropicWebhook(deps.anthropicWebhook, body, headers);
    return c.json(res.body, res.status);
  });

  app.get('/d/:orderId', async (c) => {
    c.header('cache-control', 'no-store');
    c.header('x-robots-tag', 'noindex');
    c.header('referrer-policy', 'no-referrer');
    if (!deps.delivery)
      return c.html(
        page('Descargas en mantenimiento', '<p>Probá de nuevo en unos minutos.</p>'),
        503,
      );
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || null;
    const res = await shopifyDownload(deps.delivery, c.req.param('orderId'), c.req.query('n'), {
      ip: ip && /^[0-9a-f.:]{3,45}$/i.test(ip) ? ip : null,
      userAgent: c.req.header('user-agent') ?? null,
    });
    return c.html(res.html, res.status);
  });

  app.get('/arrepentimiento', (c) => {
    c.header('cache-control', 'no-store');
    return c.html(regretForm());
  });
  app.post('/arrepentimiento', async (c) => {
    c.header('cache-control', 'no-store');
    if (!deps.regret)
      return c.html(
        page('Servicio en mantenimiento', '<p>Probá de nuevo en unos minutos.</p>'),
        503,
      );
    const body = await c.req.parseBody();
    const form: Record<string, string> = {};
    for (const k of ['email', 'order', 'message', 'website'])
      if (typeof body[k] === 'string') form[k] = body[k];
    const res = await submitRegret(deps.regret, form);
    return c.html(res.html, res.status);
  });

  app.notFound((c) => c.json({ error: 'not_found' }, 404));
  return app;
}
