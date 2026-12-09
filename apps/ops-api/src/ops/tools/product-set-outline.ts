import { z } from 'zod';
import {
  estimatedPages,
  ProductOutline,
  sectionKey,
  type EbookComponent,
} from '@autonoma/product-spec';
import { newId } from '@autonoma/shared';
import { defineTool, ToolInputError } from '../types.js';
import { assertEditable, citableSourceIds, loadProduct, ProductId } from './product-common.js';

/**
 * product-architect saves the package (§12.2 step 1): components, the ebook outline with
 * per-section briefs and sources, spreadsheet/calendar specs and the checkout bonus. Allowed
 * only before any section is written; re-saving replaces the previous outline.
 */
export const productSetOutline = defineTool({
  name: 'product_set_outline',
  description:
    'Guarda el paquete del producto: componentes (un e-book principal y exactamente un bono del checkout), índice con brief, ' +
    'palabras objetivo y fuentes por sección, y las especificaciones de planillas y calendarios. Se puede volver a guardar hasta ' +
    'que se escriba la primera sección. La respuesta incluye las section_keys creadas.',
  effect: 'internal',
  input: z.strictObject({ product_id: ProductId, outline: ProductOutline }),
  handler: async (ctx, input) => {
    const p = await loadProduct(ctx, input.product_id);
    assertEditable(p);
    const o = input.outline;

    const allowed = await citableSourceIds(ctx, p);
    const badSources = new Set<string>();
    for (const c of o.components)
      if ('chapters' in c)
        for (const ch of c.chapters)
          for (const s of ch.sections)
            for (const id of s.source_ids) if (!allowed.has(id)) badSources.add(id);
    if (badSources.size)
      throw new ToolInputError(
        `source_ids not in this product's verified sources (see product_get_brief): ${[...badSources].join(', ')}`,
      );

    const main = o.components.find(
      (c) => c.kind === 'ebook' && c.offer === 'main',
    ) as EbookComponent;
    const minPages = o.min_useful_pages ?? ctx.services.product.qa.min_useful_pages;
    const planned = estimatedPages(main, o.style);
    if (planned < minPages)
      throw new ToolInputError(
        `main ebook plans ~${planned} useful pages (${o.style}), below ${minPages}: add sections/words, or justify a lower min_useful_pages`,
      );

    const [written] = await ctx.sql<{ n: number }[]>`
      select count(*)::int as n from product_sections s join product_components c on c.id = s.component_id
      where c.product_id = ${p.id} and s.status <> 'pending'`;
    if ((written?.n ?? 0) > 0)
      throw new ToolInputError('sections were already written: the outline can no longer change');

    const sectionKeys: string[] = [];
    await ctx.sql.begin(async (tx) => {
      await tx`delete from product_sections where component_id in (select id from product_components where product_id = ${p.id})`;
      await tx`delete from product_components where product_id = ${p.id}`;
      for (const [i, c] of o.components.entries()) {
        const componentId = newId();
        const spec =
          'chapters' in c ? { subtitle: c.subtitle ?? null } : 'sheet' in c ? c.sheet : c.calendar;
        await tx`
          insert into product_components (id, product_id, kind, title, is_bonus, sort_order, spec, status, component_key, offer_role)
          values (${componentId}, ${p.id}, ${c.kind}, ${c.title}, ${c.offer === 'bump'}, ${i},
                  ${tx.json({ ...spec, value_note: c.value_note } as never)}, 'pending', ${c.key}, ${c.offer})`;
        if (!('chapters' in c)) continue;
        for (const [ci, ch] of c.chapters.entries())
          for (const [si, s] of ch.sections.entries()) {
            const key = sectionKey(c.key, ci, si);
            sectionKeys.push(key);
            await tx`
              insert into product_sections (id, component_id, section_key, chapter_index, section_index, chapter_title,
                                            chapter_objective, title, brief, target_words, required_source_ids)
              values (${newId()}, ${componentId}, ${key}, ${ci}, ${si}, ${ch.title}, ${ch.objective}, ${s.title},
                      ${s.brief}, ${s.target_words}, ${s.source_ids})`;
          }
      }
      await tx`
        update products set name = ${o.name}, slug = ${o.slug}, promise = ${o.promise},
          audience = ${tx.json({ avatar: o.avatar, not_for: o.not_for } as never)},
          outline = ${tx.json(o as never)}, style = ${o.style}
        where id = ${p.id}`;
    });

    const [check] = await ctx.sql<{ components: number; sections: number }[]>`
      select (select count(*)::int from product_components where product_id = ${p.id}) as components,
             (select count(*)::int from product_sections s join product_components c on c.id = s.component_id
               where c.product_id = ${p.id}) as sections`;
    return {
      data: {
        product_id: p.id,
        components: check?.components ?? 0,
        section_keys: sectionKeys,
        planned_useful_pages: planned,
        min_useful_pages: minPages,
      },
      verified: check?.components === o.components.length && check.sections === sectionKeys.length,
      verification: 'components and sections counted back from the database',
    };
  },
});
