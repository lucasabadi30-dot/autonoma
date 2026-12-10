import type { Sql } from 'postgres';
import type { OrderCheck } from '@autonoma/integration-shopify';
import { PRODUCTS_BUCKET, type AssetStore } from '@autonoma/integration-storage';
import { newId } from '@autonoma/shared';

/** What the download page needs from Shopify (the client, or a fake in tests). */
export interface OrderReader {
  order(orderId: string): Promise<OrderCheck | null>;
}

export interface DownloadDeps {
  sql: Sql;
  shopify: OrderReader;
  store: AssetStore;
}

/** Links issued per order before the page refuses (§10.2 caps downloads). */
export const MAX_LINKS_PER_ORDER = 60;
const LINK_TTL_S = 600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Variant name marker of the bonus version (see publishListing). */
const BONUS = /con bono/i;

export const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

export function page(title: string, body: string): string {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;color:#1d2327;line-height:1.5}
a.btn{display:block;padding:.8rem 1rem;margin:.6rem 0;background:#1f4e5f;color:#fff;border-radius:8px;text-decoration:none}
small{color:#555}</style></head><body><h1>${esc(title)}</h1>${body}</body></html>`;
}

export interface DownloadResult {
  status: 200 | 400 | 402 | 404 | 410 | 429;
  html: string;
}

/**
 * GET /d/:orderId?n=<order number>, linked from Shopify's order confirmation email (ADR-0012).
 * The order is read from Shopify on every visit: files only for a paid, not cancelled order that
 * contains our products; the bonus only if the bonus version was bought. Links last 600 s.
 */
export async function shopifyDownload(
  deps: DownloadDeps,
  orderId: string,
  orderNumber: string | undefined,
  client: { ip: string | null; userAgent: string | null },
): Promise<DownloadResult> {
  const notFound: DownloadResult = {
    status: 404,
    html: page(
      'No encontramos el pedido',
      '<p>Revisá que el enlace sea el del email de confirmación. Si el problema sigue, respondé ese email.</p>',
    ),
  };
  if (!/^\d{1,20}$/.test(orderId) || !orderNumber || !/^\d{1,12}$/.test(orderNumber))
    return { ...notFound, status: 400 };
  const order = await deps.shopify.order(orderId);
  if (!order || !order.name.replace(/\D/g, '').endsWith(orderNumber)) return notFound;
  if (order.cancelled)
    return { status: 410, html: page('Pedido cancelado', '<p>Este pedido fue cancelado.</p>') };
  if (!order.paid)
    return {
      status: 402,
      html: page(
        'Tu pago todavía no se acreditó',
        '<p>Apenas Mercado Pago lo confirme, volvé a abrir este mismo enlace y vas a ver tus archivos. Suele tardar unos minutos.</p>',
      ),
    };
  const lines = order.lines.filter((l) => l.productId && UUID.test(l.productId));
  if (!lines.length) return notFound;
  const ref = `shopify:${orderId}`;
  const [{ n } = { n: 0 }] = await deps.sql<{ n: number }[]>`
    select count(*)::int as n from download_events where external_order = ${ref}`;
  if (n >= MAX_LINKS_PER_ORDER)
    return {
      status: 429,
      html: page(
        'Límite de descargas alcanzado',
        '<p>Ya se generaron muchos enlaces para este pedido. Respondé el email de confirmación y te ayudamos.</p>',
      ),
    };
  const productIds = [...new Set(lines.map((l) => l.productId!))];
  const bonusFor = new Set(
    lines.filter((l) => BONUS.test(l.variantTitle ?? '')).map((l) => l.productId!),
  );
  const files = await deps.sql<
    {
      asset_id: string;
      product_id: string;
      product: string;
      title: string;
      offer_role: string | null;
      kind: string;
      storage_bucket: string;
      storage_path: string;
    }[]
  >`
    select distinct on (c.id) a.id as asset_id, c.product_id, p.name as product, c.title, c.offer_role,
           a.kind, a.storage_bucket, a.storage_path
    from product_components c
    join products p on p.id = c.product_id
    join assets a on a.owner_type = 'product_component' and a.owner_id = c.id
    where c.product_id = any(${productIds}) and a.storage_bucket = ${PRODUCTS_BUCKET}
    order by c.id, a.created_at desc`;
  const allowed = files
    .filter(
      (f) => f.offer_role === 'main' || (f.offer_role === 'bump' && bonusFor.has(f.product_id)),
    )
    .sort((a, b) => a.product.localeCompare(b.product) || a.title.localeCompare(b.title));
  if (!allowed.length) return notFound;
  const links: string[] = [];
  for (const f of allowed) {
    const url = await deps.store.signedUrl(f.storage_bucket, f.storage_path, LINK_TTL_S);
    links.push(
      `<a class="btn" href="${esc(url)}">${esc(f.title)} <small style="color:#dfe">(${esc(f.kind.toUpperCase())})</small></a>`,
    );
  }
  const ua = client.userAgent?.slice(0, 300) ?? null;
  for (const f of allowed)
    await deps.sql`
      insert into download_events (id, asset_id, external_order, ip, user_agent)
      values (${newId()}, ${f.asset_id}, ${ref}, ${client.ip}, ${ua})`;
  return {
    status: 200,
    html: page(
      `Tus archivos — pedido ${order.name}`,
      `${links.join('\n')}<p><small>Los enlaces vencen en 10 minutos: si vence uno, volvé a abrir el enlace del email. Guardá los archivos en tu dispositivo.</small></p>`,
    ),
  };
}
