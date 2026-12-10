import type { Sql } from 'postgres';
import { disclaimersFor, type ProductConfig } from '@autonoma/config';
import type { ShopifyClient, Listing } from '@autonoma/integration-shopify';
import { ProductOutline } from '@autonoma/product-spec';
import { describeClaims, fabricatedClaims, newId } from '@autonoma/shared';

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const FORMAT: Record<string, string> = {
  ebook: 'PDF',
  spreadsheet: 'planilla Excel (XLSX)',
  calendar: 'PDF imprimible',
};

export interface ListingDoc {
  title: string;
  html: string;
  /** Plain text of everything shown, for the claims guard and SEO. */
  text: string;
  seoDescription: string;
}

/**
 * The product page (Shopify description), built from the approved outline without an LLM:
 * promise, contents, who it is for and not for, delivery and the required disclaimers (§8.4).
 * No testimonials or social proof sections exist (§14.2).
 */
export function listingDoc(outline: ProductOutline, disclaimers: string[]): ListingDoc {
  const main = outline.components.filter((c) => c.offer === 'main');
  const bump = outline.components.find((c) => c.offer === 'bump');
  const ebook = outline.components.find((c) => c.kind === 'ebook' && c.offer === 'main');
  const parts: string[] = [];
  const text: string[] = [];
  const p = (t: string) => {
    parts.push(`<p>${esc(t)}</p>`);
    text.push(t);
  };
  const h = (t: string) => {
    parts.push(`<h3>${esc(t)}</h3>`);
    text.push(t);
  };
  const ul = (items: string[]) => {
    parts.push(`<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`);
    text.push(...items);
  };
  p(outline.promise);
  h('Qué incluye');
  ul(main.map((c) => `${c.title} (${FORMAT[c.kind] ?? c.kind}): ${c.value_note}`));
  if (ebook && 'chapters' in ebook && ebook.chapters) {
    h('Qué vas a encontrar en el e-book');
    ul(ebook.chapters.map((ch) => ch.title));
  }
  if (bump) {
    h(`Opcional: ${bump.title}`);
    p(
      `${outline.bump_pitch} Lo sumás eligiendo la versión «con bono»; no viene marcado por defecto.`,
    );
  }
  h('Para quién es');
  p(outline.avatar);
  h('No es para vos si');
  ul(outline.not_for);
  h('Cómo lo recibís');
  p(
    'Es un producto digital: no se envía nada por correo postal. Apenas se acredita el pago, el email de confirmación del pedido trae el enlace para descargar los archivos.',
  );
  h('Aclaraciones');
  for (const d of disclaimers) p(d);
  const seo = outline.promise.length > 155 ? `${outline.promise.slice(0, 152)}…` : outline.promise;
  return {
    title: outline.name,
    html: parts.join('\n'),
    text: text.join('\n'),
    seoDescription: seo,
  };
}

export interface ListingDeps {
  sql: Sql;
  shopify: ShopifyClient;
  product: ProductConfig;
  /** Store image URLs (see listingImageUrls); none → the listing goes out without images. */
  imageUrls?: string[];
}

export type ListingOutcome = { listing: Listing } | { error: string } | { skipped: string };

export const BONUS_SUFFIX = 'con bono';

/** Publishes (or updates) the product in the Shopify store and records the page. */
export async function publishListing(deps: ListingDeps, productId: string): Promise<Listing> {
  const [p] = await deps.sql<
    {
      slug: string;
      outline: unknown;
      risk_flags: string[];
      brand_id: string | null;
      brand: string | null;
    }[]
  >`
    select p.slug, p.outline, p.risk_flags, p.brand_id, b.name as brand
    from products p left join brands b on b.id = p.brand_id where p.id = ${productId}`;
  if (!p) throw new Error(`unknown product ${productId}`);
  const outline = ProductOutline.parse(p.outline);
  const offers = await deps.sql<{ id: string; kind: string; name: string; price_cents: bigint }[]>`
    select id, kind, name, price_cents from offers
    where product_id = ${productId} and active and currency = 'ARS' order by kind desc`;
  const main = offers.find((o) => o.kind === 'main');
  const bump = offers.find((o) => o.kind === 'bump');
  if (!main) throw new Error('product has no active main offer');
  const doc = listingDoc(outline, disclaimersFor(deps.product, p.risk_flags));
  const hits = fabricatedClaims(doc.text);
  if (hits.length) throw new Error(`listing text has invented claims: ${describeClaims(hits)}`);
  const variants = [
    { name: 'Versión completa', priceCents: main.price_cents, offerIds: [main.id] },
  ];
  if (bump)
    variants.push({
      name: `Versión completa ${BONUS_SUFFIX}`,
      priceCents: main.price_cents + bump.price_cents,
      offerIds: [main.id, bump.id],
    });
  const listing = await deps.shopify.upsertListing({
    productId,
    handle: p.slug,
    title: doc.title,
    descriptionHtml: doc.html,
    seoTitle: doc.title.slice(0, 70),
    seoDescription: doc.seoDescription,
    vendor: p.brand ?? 'Dumo',
    variants,
    imageUrls: deps.imageUrls ?? [],
  });
  const [v] = await deps.sql<{ version: number }[]>`
    select coalesce(max(version), 0)::int + 1 as version from pages
    where product_id = ${productId} and path = ${`/products/${listing.handle}`}`;
  await deps.sql.begin(async (tx) => {
    await tx`update pages set status = 'archived' where product_id = ${productId} and status = 'published'`;
    await tx`
      insert into pages (id, brand_id, product_id, path, spec, version, status, published_at)
      values (${newId()}, ${p.brand_id}, ${productId}, ${`/products/${listing.handle}`},
              ${tx.json({ store: 'shopify', ...listing, variants: variants.map((x) => ({ ...x, priceCents: x.priceCents.toString() })) } as never)},
              ${v!.version}, 'published', now())`;
  });
  return listing;
}

export async function recordListing(
  sql: Sql,
  productId: string,
  outcome: ListingOutcome,
): Promise<void> {
  const [row] = await sql<{ attempts: number | null }[]>`
    select (quality_report->'listing'->>'attempts')::int as attempts from products where id = ${productId}`;
  const prev = row?.attempts ?? 0;
  const listing =
    'listing' in outcome
      ? {
          passed: true,
          attempts: prev + 1,
          url: outcome.listing.onlineStoreUrl,
          handle: outcome.listing.handle,
        }
      : 'error' in outcome
        ? { passed: false, attempts: prev + 1, reason: outcome.error.slice(0, 500) }
        : { attempts: prev, reason: outcome.skipped };
  await sql`
    update products set quality_report = coalesce(quality_report, '{}'::jsonb)
      || jsonb_build_object('listing', ${sql.json({ ...listing, at: new Date().toISOString() } as never)}::jsonb)
    where id = ${productId}`;
}
