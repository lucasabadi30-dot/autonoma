import { z } from 'zod';
import { CalendarDraft, ProductOutline, SheetSpec } from '@autonoma/product-spec';
import { describeClaims, fabricatedClaims } from '@autonoma/shared';
import { defineTool, ToolInputError } from '../types.js';
import { assertEditable, loadProduct, ProductId } from './product-common.js';

/**
 * compliance-reviewer aligns what is sold with what is delivered (§8.5, Defensa del Consumidor)
 * when the gap is not in a section: it narrows the promise or the checkout bonus pitch, or
 * completes the spec of a component the design step generates by code (spreadsheet, calendar).
 * The outline keeps validating; nothing is invented (fabricated-claims guard).
 */
export const productReviseOffer = defineTool({
  name: 'product_revise_offer',
  description:
    'Alinea lo que se vende con lo que se entrega cuando el problema no está en una sección: acotá la promesa o el bump_pitch ' +
    'a lo que el producto trae, o corregí el spec de una planilla/calendario (columnas, fórmulas dentro de la tabla, ejemplos ' +
    'rotulados como ejemplo). Reemplaza el spec completo del componente. No agregues afirmaciones nuevas.',
  effect: 'internal',
  input: z
    .strictObject({
      product_id: ProductId,
      reason: z.string().min(10).max(600).describe('Qué desajuste corrige.'),
      promise: z.string().min(20).max(300).optional(),
      bump_pitch: z.string().min(20).max(400).optional(),
      components: z
        .array(
          z.union([
            z.strictObject({ component_key: z.string(), sheet: SheetSpec }),
            z.strictObject({ component_key: z.string(), calendar: CalendarDraft }),
          ]),
        )
        .max(4)
        .optional(),
    })
    .refine((i) => i.promise || i.bump_pitch || i.components?.length, 'nothing to revise'),
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    assertEditable(p);
    if (!p.outline) throw new ToolInputError('the product has no outline yet');
    const outline = structuredClone(p.outline) as Record<string, unknown> & {
      components: Record<string, unknown>[];
    };
    const copy = [input.promise, input.bump_pitch].filter(Boolean).join('\n');
    const hits = fabricatedClaims(copy);
    if (hits.length) throw new ToolInputError(`invented claims: ${describeClaims(hits)}`);
    if (input.promise) outline.promise = input.promise;
    if (input.bump_pitch) outline.bump_pitch = input.bump_pitch;
    const changed: string[] = [];
    for (const c of input.components ?? []) {
      const target = outline.components.find((x) => x.key === c.component_key);
      if (!target) throw new ToolInputError(`unknown component_key ${c.component_key}`);
      if ('sheet' in c) {
        if (target.kind !== 'spreadsheet')
          throw new ToolInputError(`${c.component_key} is not a spreadsheet`);
        target.sheet = c.sheet;
      } else {
        if (target.kind !== 'calendar')
          throw new ToolInputError(`${c.component_key} is not a calendar`);
        target.calendar = c.calendar;
      }
      changed.push(c.component_key);
    }
    const parsed = ProductOutline.safeParse(outline);
    if (!parsed.success)
      throw new ToolInputError(`revised outline is invalid: ${parsed.error.message.slice(0, 800)}`);
    const o = parsed.data;
    await ctx.sql.begin(async (tx) => {
      await tx`update products set outline = ${tx.json(o as never)}, promise = ${o.promise} where id = ${p.id}`;
      for (const key of changed) {
        const c = o.components.find((x) => x.key === key)!;
        const spec = 'sheet' in c ? c.sheet : 'calendar' in c ? c.calendar : null;
        await tx`
          update product_components set spec = ${tx.json({ ...spec, value_note: c.value_note } as never)}
          where product_id = ${p.id} and component_key = ${key}`;
      }
    });
    const [back] = await ctx.sql<{ promise: string; bump: string | null }[]>`
      select outline->>'promise' as promise, outline->>'bump_pitch' as bump from products where id = ${p.id}`;
    return {
      data: {
        product_id: p.id,
        promise: back?.promise,
        bump_pitch: back?.bump,
        components: changed,
        reason: input.reason,
      },
      verified: back?.promise === o.promise,
      verification: 'products.outline and product_components.spec read back',
    };
  },
});
