import type { Sql } from 'postgres';
import { PRODUCTS_BUCKET, type AssetStore } from '@autonoma/integration-storage';
import { ProductOutline } from '@autonoma/product-spec';
import { newId } from '@autonoma/shared';
import { DEFAULT_THEME, renderListingImage } from '@autonoma/template-ebook';
import type { Browser } from 'playwright';

const BADGE: Record<string, string> = {
  ebook: 'E-book PDF',
  spreadsheet: 'Planilla Excel',
  calendar: 'Calendario imprimible',
  checklist: 'Checklist',
  guide: 'Guía',
  template: 'Plantilla',
};

/** Shopify fetches originalSource asynchronously after productSet: give it an hour. */
export const LISTING_IMAGE_URL_TTL_S = 3600;

export interface ListingImageDeps {
  sql: Sql;
  store: AssetStore;
  /** Lazily launched only when the image must be rendered. */
  browser: () => Promise<Browser>;
}

/**
 * The product's store image (rendered once, then reused): cover mockup with the brand colors and
 * what is included. Returns signed URLs for Shopify to download.
 */
export async function listingImageUrls(
  deps: ListingImageDeps,
  productId: string,
): Promise<string[]> {
  const [existing] = await deps.sql<{ storage_bucket: string; storage_path: string }[]>`
    select storage_bucket, storage_path from assets
    where owner_type = 'product' and owner_id = ${productId} and kind = 'listing_image' and status = 'ready'
    order by created_at desc limit 1`;
  if (existing)
    return [
      await deps.store.signedUrl(
        existing.storage_bucket,
        existing.storage_path,
        LISTING_IMAGE_URL_TTL_S,
      ),
    ];

  const [p] = await deps.sql<
    {
      slug: string;
      outline: unknown;
      brand_name: string | null;
      primary: string | null;
      accent: string | null;
    }[]
  >`
    select p.slug, p.outline, b.name as brand_name,
           b.identity->'palette'->>'primary' as primary, b.identity->'palette'->>'accent' as accent
    from products p left join brands b on b.id = p.brand_id where p.id = ${productId}`;
  if (!p) throw new Error(`unknown product ${productId}`);
  const outline = ProductOutline.parse(p.outline);
  const main = outline.components.filter((c) => c.offer === 'main');
  const badges = [...new Set(main.map((c) => BADGE[c.kind] ?? c.title))];
  const png = await renderListingImage(
    {
      title: outline.name,
      subtitle: outline.promise.length <= 110 ? outline.promise : undefined,
      badges,
      theme: {
        name: p.brand_name ?? 'Dumo',
        primary: p.primary ?? DEFAULT_THEME.primary,
        accent: p.accent ?? DEFAULT_THEME.accent,
      },
    },
    await deps.browser(),
  );
  const obj = await deps.store.put(
    PRODUCTS_BUCKET,
    `${p.slug}/listing/cover-1200.png`,
    new Uint8Array(png),
    'image/png',
  );
  await deps.sql`
    insert into assets (id, owner_type, owner_id, kind, storage_bucket, storage_path, bytes, sha256,
                        width, height, generator, ai_generated)
    values (${newId()}, 'product', ${productId}, 'listing_image', ${obj.bucket}, ${obj.path}, ${obj.bytes},
            ${obj.sha256}, 1200, 1200, ${deps.sql.json({ template: 'listing-image' } as never)}, false)`;
  return [await deps.store.signedUrl(obj.bucket, obj.path, LISTING_IMAGE_URL_TTL_S)];
}
