import type { Sql } from 'postgres';
import { PRODUCTS_BUCKET, type AssetStore } from '@autonoma/integration-storage';
import { ProductOutline } from '@autonoma/product-spec';
import { describeClaims, fabricatedClaims, newId } from '@autonoma/shared';
import {
  DEFAULT_THEME,
  renderAdImage,
  type AdFormat,
  type AdLayout,
  type BrandTheme,
} from '@autonoma/template-ebook';
import type { Browser } from 'playwright';

/** Cut at a word boundary, never mid-word, with an ellipsis only when something was dropped. */
export function clip(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).replace(/[\s,;:.-]+$/, '')}…`;
}
const firstSentence = (s: string) => s.split(/(?<=[.!?])\s/)[0] ?? s;

export interface AdCopy {
  layout: AdLayout;
  hook: string;
  bullets: string[];
  primaryText: string;
  headline: string;
  description: string;
}

const KIND: Record<string, string> = {
  ebook: 'E-book PDF',
  spreadsheet: 'Planilla Excel',
  calendar: 'Calendario imprimible',
};

/**
 * Three angles built only from the approved outline (no LLM, nothing invented): the promise, what
 * is included, and who it is for. Every text goes through the fabricated-claims guard.
 */
export function adCopies(outline: ProductOutline): AdCopy[] {
  const main = outline.components.filter((c) => c.offer === 'main');
  const included = main.map((c) => `${KIND[c.kind] ?? 'Material'}: ${c.title}`);
  const headline = clip(outline.name, 40);
  const description = 'Producto digital. Descarga inmediata.';
  const body = `${outline.promise}\n\nIncluye: ${main.map((c) => c.title).join(' + ')}. Lo descargás apenas se acredita el pago.`;
  const copies: AdCopy[] = [
    {
      layout: 'promise',
      hook: clip(firstSentence(outline.promise), 70),
      bullets: [clip(main.map((c) => KIND[c.kind] ?? c.title).join(' + '), 60)],
      primaryText: body,
      headline,
      description,
    },
    {
      layout: 'contents',
      hook: 'Qué incluye',
      bullets: [...included.map((i) => clip(i, 44)).slice(0, 2), 'Descarga inmediata'],
      primaryText: `${included.join('\n')}\n\n${outline.promise}`,
      headline,
      description,
    },
    {
      layout: 'audience',
      hook: clip(
        `Para vos si ${firstSentence(outline.avatar).replace(/^[A-ZÁÉÍÓÚ]/, (c) => c.toLowerCase())}`,
        80,
      ),
      bullets: ['Sin suscripciones: pagás una vez', 'Lo usás en la compu o impreso'],
      primaryText: `${firstSentence(outline.avatar)}\n\n${body}`,
      headline,
      description,
    },
  ];
  for (const c of copies) {
    const text = [c.hook, ...c.bullets, c.primaryText, c.headline, c.description].join('\n');
    const hits = fabricatedClaims(text);
    if (hits.length)
      throw new Error(`ad copy (${c.layout}) has invented claims: ${describeClaims(hits)}`);
  }
  return copies;
}

export interface AdCreativeDeps {
  sql: Sql;
  store: AssetStore;
  browser: () => Promise<Browser>;
}

export interface StoredCreative {
  creativeId: string;
  layout: AdLayout;
  copy: AdCopy;
  images: Record<AdFormat, { bucket: string; path: string }>;
}

/**
 * Renders and stores the static creatives of a product once (square + story per angle) and
 * records them in `creatives` with compliance 'pass' (deterministic guard). Idempotent.
 */
export async function ensureAdCreatives(
  deps: AdCreativeDeps,
  productId: string,
): Promise<StoredCreative[]> {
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
  const theme: BrandTheme = {
    name: p.brand_name ?? 'Dumo',
    primary: p.primary ?? DEFAULT_THEME.primary,
    accent: p.accent ?? DEFAULT_THEME.accent,
  };
  const existing = await deps.sql<
    {
      id: string;
      format: string;
      script: { layout: AdLayout; copy: AdCopy; images: StoredCreative['images'] };
    }[]
  >`
    select id, format, script from creatives
    where product_id = ${productId} and format = 'static' and status in ('approved','live')`;
  const out: StoredCreative[] = existing.map((e) => ({
    creativeId: e.id,
    layout: e.script.layout,
    copy: e.script.copy,
    images: e.script.images,
  }));
  for (const copy of adCopies(outline)) {
    if (out.some((c) => c.layout === copy.layout)) continue;
    const images = {} as StoredCreative['images'];
    const assetIds: string[] = [];
    for (const format of ['square', 'story'] as const) {
      const png = await renderAdImage(
        {
          layout: copy.layout,
          format,
          hook: copy.hook,
          title: outline.name,
          bullets: copy.bullets,
          theme,
        },
        await deps.browser(),
      );
      const obj = await deps.store.put(
        PRODUCTS_BUCKET,
        `${p.slug}/ads/${copy.layout}-${format}.png`,
        new Uint8Array(png),
        'image/png',
      );
      const assetId = newId();
      await deps.sql`
        insert into assets (id, owner_type, owner_id, kind, storage_bucket, storage_path, bytes, sha256,
                            width, height, generator, ai_generated)
        values (${assetId}, 'product', ${productId}, ${`ad_${format}`}, ${obj.bucket}, ${obj.path}, ${obj.bytes},
                ${obj.sha256}, 1080, ${format === 'square' ? 1080 : 1920},
                ${deps.sql.json({ template: 'ad-image', layout: copy.layout } as never)}, false)`;
      images[format] = { bucket: obj.bucket, path: obj.path };
      assetIds.push(assetId);
    }
    const creativeId = newId();
    await deps.sql`
      insert into creatives (id, product_id, format, hook, primary_text, headline, description, cta,
                             asset_ids, script, compliance, status)
      values (${creativeId}, ${productId}, 'static', ${copy.hook}, ${copy.primaryText}, ${copy.headline},
              ${copy.description}, 'SHOP_NOW', ${assetIds},
              ${deps.sql.json({ layout: copy.layout, copy, images } as never)},
              ${deps.sql.json({ status: 'pass', guard: 'fabricatedClaims', at: new Date().toISOString() } as never)},
              'approved')`;
    out.push({ creativeId, layout: copy.layout, copy, images });
  }
  return out;
}
