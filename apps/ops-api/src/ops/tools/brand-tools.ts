import { z } from 'zod';
import {
  BrandIdentity,
  buildBrandKit,
  decideBrand,
  paletteIssues,
  type BrandDecision,
} from '@autonoma/brand-kit';
import { BRANDS_BUCKET } from '@autonoma/integration-storage';
import { newId } from '@autonoma/shared';
import { defineTool, ToolInputError, type ToolContext, type ToolSuccess } from '../types.js';
import type { BrandServices } from '../services.js';
import { loadProduct, ProductId } from './product-common.js';
import { brandTasks } from './brand-tasks.js';

/** Brands that count as active for §13.1 (a draft or pending one already exists). */
const ACTIVE = ['draft', 'pending_owner_assets', 'active'];

const noBrands: BrandServices = { assets: null, houseDomain: null, maxActiveBrands: 4 };
const brandServices = (ctx: ToolContext): BrandServices => ctx.services.brands ?? noBrands;

interface BrandRow {
  id: string;
  slug: string;
  name: string;
  status: string;
  subdomain: string | null;
  identity: Partial<BrandIdentity>;
  version: number;
  kit_asset_id: string | null;
  niche: string | null;
  products: number;
}

async function activeBrands(ctx: ToolContext): Promise<BrandRow[]> {
  return ctx.sql<BrandRow[]>`
    select b.id, b.slug, b.name, b.status, b.subdomain, b.identity, b.version, b.kit_asset_id,
           n.name as niche, (select count(*)::int from products p where p.brand_id = b.id) as products
    from brands b left join niches n on n.id = b.niche_id
    where b.status = any(${ACTIVE}) order by b.created_at`;
}

export const brandGet = defineTool({
  name: 'brand_get',
  description:
    'Marcas activas (para decidir reutilizar o crear, regla 13.1) o, con brand_id, la identidad completa de una marca, su kit y sus tareas del Dueño.',
  effect: 'read',
  input: z.strictObject({ brand_id: z.uuid().optional() }),
  handler: async (ctx, input): Promise<ToolSuccess> => {
    const svc = brandServices(ctx);
    if (!input.brand_id) {
      const rows = await activeBrands(ctx);
      return {
        data: {
          max_active_brands: svc.maxActiveBrands,
          brands: rows.map((b) => ({
            brand_id: b.id,
            slug: b.slug,
            name: b.name,
            status: b.status,
            niche: b.niche,
            products: b.products,
            tagline: b.identity.tagline ?? null,
            voice: b.identity.voice?.adjectives ?? [],
          })),
        },
        verified: true,
        verification: 'brands read',
      };
    }
    const [b] = await ctx.sql<BrandRow[]>`
      select b.id, b.slug, b.name, b.status, b.subdomain, b.identity, b.version, b.kit_asset_id,
             n.name as niche, (select count(*)::int from products p where p.brand_id = b.id) as products
      from brands b left join niches n on n.id = b.niche_id where b.id = ${input.brand_id}`;
    if (!b) throw new ToolInputError(`unknown brand_id ${input.brand_id}`);
    const tasks = await ctx.sql<{ kind: string; title: string; status: string }[]>`
      select kind, title, status from human_tasks
      where blocking_entity_type = 'brand' and blocking_entity_id = ${b.id} order by created_at`;
    return {
      data: { ...b, kit_ready: b.kit_asset_id !== null, owner_tasks: tasks },
      verified: true,
      verification: 'brand row and its human_tasks read',
    };
  },
});

const Fit = z.strictObject({
  brand_id: z.uuid(),
  fits: z.boolean(),
  score: z.number().min(0).max(10),
  reason: z.string().min(10).max(400),
});

export const BrandProposeInput = z.strictObject({
  product_id: ProductId,
  /** One assessment per active brand from brand_get (empty when there is none). */
  fits: z.array(Fit).max(20),
  projected_products: z.int().min(1).max(50),
  audience_distinct: z.boolean(),
  rationale_md: z.string().min(30).max(4000),
  /** Required when the rule ends up creating a brand (no active brand fits). */
  identity: BrandIdentity.optional(),
});

/**
 * §13.1 decided in code from the agent's assessment, then: reuse → assign the brand to the
 * product; create → validate the identity, render and store the kit, insert the brand with its
 * owner tasks (Facebook Page, pixel, Instagram). Logged in `decisions` either way.
 */
export const brandPropose = defineTool({
  name: 'brand_propose',
  description:
    'Asigna la marca al producto aplicando la regla 13.1 en código: mandá tu evaluación de cada marca activa (fits/score), ' +
    'cuántos productos proyectás en el nicho y si la audiencia es claramente distinta. Si el resultado es crear, ' +
    'hace falta `identity` (nombre, paleta con contraste AA, tipografías, isotipo, voz): se genera el kit y se abren las tareas del Dueño.',
  effect: 'internal',
  input: BrandProposeInput,
  handler: async (ctx, input): Promise<ToolSuccess> => {
    const svc = brandServices(ctx);
    const p = await loadProduct(ctx, input.product_id);
    const [cur] = await ctx.sql<{ brand_id: string | null }[]>`
      select brand_id from products where id = ${p.id}`;
    if (cur?.brand_id)
      return {
        data: { product_id: p.id, brand_id: cur.brand_id, action: 'already_assigned' },
        verified: true,
        verification: 'products.brand_id already set',
      };
    const active = await activeBrands(ctx);
    const ids = new Set(active.map((b) => b.id));
    const given = new Set(input.fits.map((f) => f.brand_id));
    const missing = active.filter((b) => !given.has(b.id)).map((b) => b.slug);
    const unknown = input.fits.filter((f) => !ids.has(f.brand_id)).map((f) => f.brand_id);
    if (missing.length || unknown.length)
      throw new ToolInputError(
        `assess every active brand from brand_get exactly once (missing: ${missing.join(', ') || '—'}; not active: ${unknown.join(', ') || '—'})`,
      );
    const decision: BrandDecision = decideBrand({
      fits: input.fits,
      projected_products: input.projected_products,
      audience_distinct: input.audience_distinct,
      active_brands: active.length,
      max_active_brands: svc.maxActiveBrands,
    });
    const inputs = {
      product_id: p.id,
      fits: input.fits,
      projected_products: input.projected_products,
      audience_distinct: input.audience_distinct,
      active_brands: active.length,
      max_active_brands: svc.maxActiveBrands,
    };

    if (decision.action === 'reuse') {
      await ctx.sql.begin(async (tx) => {
        await tx`update products set brand_id = ${decision.brand_id} where id = ${p.id} and brand_id is null`;
        await tx`
          insert into decisions (id, made_by, kind, subject_type, subject_id, rationale_md, inputs)
          values (${newId()}, ${ctx.caller.agent}, 'brand_reused', 'product', ${p.id},
                  ${`${decision.reason}\n\n${input.rationale_md}`}, ${tx.json(inputs as never)})`;
      });
      const [after] = await ctx.sql<{ brand_id: string | null }[]>`
        select brand_id from products where id = ${p.id}`;
      return {
        data: {
          product_id: p.id,
          brand_id: decision.brand_id,
          action: 'reuse',
          reason: decision.reason,
        },
        verified: after?.brand_id === decision.brand_id,
        verification: 'products.brand_id read back',
      };
    }

    if (!input.identity)
      throw new ToolInputError(
        `rule 13.1 says create a new brand (${decision.reason}): send \`identity\` and call again`,
      );
    const id = input.identity;
    const issues = paletteIssues(id.palette);
    if (issues.length)
      throw new ToolInputError(`palette fails WCAG AA: ${issues.join('; ')}. Adjust the colors`);
    const forbidden = id.voice.forbidden_words.map((w) => w.toLowerCase());
    if (forbidden.some((w) => `${id.name} ${id.tagline}`.toLowerCase().includes(w)))
      throw new ToolInputError('the name or tagline uses one of the brand’s own forbidden words');
    const [taken] = await ctx.sql<{ slug: string }[]>`
      select slug from brands where slug = ${id.slug} or subdomain = ${id.slug} or lower(name) = lower(${id.name})`;
    if (taken)
      throw new ToolInputError(`a brand named ${taken.slug} already exists: pick another name`);

    const brandId = newId();
    const kit = buildBrandKit(id, svc.houseDomain); // throws on a broken outline: nothing saved
    let kitAssetId: string | null = null;
    if (svc.assets) {
      const stored = await svc.assets.put(
        BRANDS_BUCKET,
        `b/${brandId}/v1/${id.slug}-kit.zip`,
        kit.zip,
        'application/zip',
      );
      kitAssetId = newId();
      await ctx.sql`
        insert into assets (id, owner_type, owner_id, kind, storage_bucket, storage_path, bytes, sha256, generator)
        values (${kitAssetId}, 'brand', ${brandId}, 'brand_kit', ${stored.bucket}, ${stored.path},
                ${stored.bytes}, ${stored.sha256},
                ${ctx.sql.json({ by: '@autonoma/brand-kit', files: [...kit.files.keys()] } as never)})`;
    }
    const [opp] = await ctx.sql<{ niche_id: string | null }[]>`
      select o.niche_id from products p left join opportunities o on o.id = p.opportunity_id
      where p.id = ${p.id}`;
    const tasks = brandTasks(id, brandId, svc.houseDomain);
    await ctx.sql.begin(async (tx) => {
      await tx`
        insert into brands (id, slug, name, niche_id, status, subdomain, identity, legal_entity, kit_asset_id)
        values (${brandId}, ${id.slug}, ${id.name}, ${opp?.niche_id ?? null}, 'pending_owner_assets',
                ${id.slug}, ${tx.json(id as never)},
                ${tx.json({ pending: 'datos del vendedor (OWNER_TODO 16)' } as never)}, ${kitAssetId})`;
      for (const t of tasks)
        await tx`
          insert into human_tasks (id, kind, title, instructions_md, blocking_entity_type, blocking_entity_id,
                                   dedupe_key, fields)
          values (${newId()}, ${t.kind}, ${t.title}, ${t.instructions_md}, 'brand', ${brandId},
                  ${t.dedupe_key}, ${tx.json(t.fields as never)})
          on conflict (dedupe_key) where dedupe_key is not null do nothing`;
      await tx`update products set brand_id = ${brandId} where id = ${p.id} and brand_id is null`;
      await tx`
        insert into decisions (id, made_by, kind, subject_type, subject_id, rationale_md, inputs)
        values (${newId()}, ${ctx.caller.agent}, 'brand_created', 'brand', ${brandId},
                ${`${decision.reason}\n\n${input.rationale_md}`}, ${tx.json(inputs as never)})`;
    });
    const [b] = await ctx.sql<{ id: string; tasks: number }[]>`
      select b.id, (select count(*)::int from human_tasks h where h.blocking_entity_id = b.id) as tasks
      from brands b join products p on p.brand_id = b.id where b.id = ${brandId} and p.id = ${p.id}`;
    return {
      data: {
        product_id: p.id,
        brand_id: brandId,
        action: 'create',
        reason: decision.reason,
        kit_stored: kitAssetId !== null,
        kit_files: kit.files.size,
        owner_tasks: b?.tasks ?? 0,
        subdomain: svc.houseDomain ? `${id.slug}.${svc.houseDomain}` : null,
      },
      verified: b?.id === brandId,
      verification: 'brand, product.brand_id and human_tasks read back',
    };
  },
});

export const brandSubmitResult = defineTool({
  name: 'brand_submit_result',
  description:
    'Resultado final de brand-designer: la marca quedó asignada al producto con brand_propose. Una sola vez, al terminar.',
  effect: 'internal',
  input: z.strictObject({
    product_id: ProductId,
    brand_id: z.uuid(),
    summary_md: z.string().min(30).max(4000),
  }),
  handler: async (ctx, input) => {
    const [p] = await ctx.sql<{ brand_id: string | null }[]>`
      select brand_id from products where id = ${input.product_id}`;
    if (!p) throw new ToolInputError(`unknown product_id ${input.product_id}`);
    if (p.brand_id !== input.brand_id)
      throw new ToolInputError('the product has no such brand yet: call brand_propose first');
    return {
      data: { product_id: input.product_id, brand_id: input.brand_id },
      verified: true,
      verification: 'products.brand_id read back',
    };
  },
});
