import type { Sql } from 'postgres';
import { defaultsAsSettings, loadConfig } from '@autonoma/config';
import { newId } from '@autonoma/shared';

/**
 * Idempotent base seed (Etapa 1):
 * - settings: one row per defaults.yaml section (never overwrites edits).
 * - kill_switch: the single row, disengaged.
 * - tax_rules: placeholders flagged `needs_accountant_review`; rates are the
 *   reference example of §11.5 and must be confirmed by the owner's accountant.
 * - budget_policies: global day/month caps at 0 = no ad spend allowed.
 */
export const TAX_RULE_PLACEHOLDERS = [
  {
    code: 'iibb_caba',
    kind: 'percentage',
    rate: '0.030000',
    appliesTo: 'gross_revenue',
    notes: 'needs_accountant_review: jurisdicción y alícuota de IIBB a confirmar (OWNER_TODO #3)',
  },
  {
    code: 'iva_servicios_digitales',
    kind: 'percentage',
    rate: '0.210000',
    appliesTo: 'meta_ad_spend',
    notes:
      'needs_accountant_review: IVA 21% sobre servicios digitales del exterior; no recuperable para monotributo',
  },
  {
    code: 'percepcion_rg_5617',
    kind: 'percentage',
    rate: null,
    appliesTo: 'meta_ad_spend',
    notes:
      'needs_accountant_review: percepción sobre pagos en moneda extranjera; alícuota y si aplica a la pauta',
  },
  {
    code: 'monotributo_mensual',
    kind: 'fixed',
    rate: null,
    appliesTo: 'monthly_fixed',
    notes: 'needs_accountant_review: cuota mensual según categoría del Dueño',
  },
] as const;

/** ADR-0012: single Shopify store; every product reuses this brand (one Page, one pixel). */
export const HOUSE_BRAND = {
  slug: 'dumo',
  name: 'Dumo',
  identity: {
    name: 'Dumo',
    slug: 'dumo',
    tagline: 'Guías y planillas prácticas para el día a día',
    palette: {
      primary: '#1f4e5f',
      secondary: '#e8f1f2',
      accent: '#c8553d',
      background: '#fbfaf7',
      text: '#1d2327',
      success: '#2e7d4f',
      warning: '#b26a00',
      danger: '#b3261e',
    },
    fonts: { heading: 'Montserrat', body: 'Inter' },
    radius_px: 10,
    mark: { shape: 'rounded-square', initials: 'D' },
    photo_style: 'Fotos reales de escritorios, cuadernos y celulares; luz natural, sin caras.',
    voice: {
      adjectives: ['clara', 'práctica', 'cercana'],
      forbidden_words: ['millonario', 'garantizado', 'milagro'],
      sample: 'Empezá por lo que te ocupa más tiempo: el resto lo ordenamos después.',
    },
    do: ['Ejemplos con precios en pesos', 'Pasos cortos y concretos'],
    dont: ['Prometer resultados garantizados', 'Mostrar testimonios'],
  },
  tasks: [
    {
      kind: 'brand_facebook_page',
      title: 'ID de la Página de Facebook única (Dumo)',
      instructions_md:
        'Una sola Página para todos los productos (ADR-0012). Creala en el porfolio dumo.ar si no existe, asignala al usuario del sistema «autonoma-staging» y pegá acá su **ID** (número).',
      field: { key: 'meta_page_id', label: 'ID de la Página de Facebook' },
    },
    {
      kind: 'brand_meta_pixel',
      title: 'ID del píxel único (Dumo)',
      instructions_md:
        'Un solo píxel/conjunto de datos, conectado a Shopify con el canal **Facebook e Instagram** (lo instala en la tienda, con la API de conversiones). Pegá acá su **ID** (número).',
      field: { key: 'meta_pixel_id', label: 'ID del píxel / conjunto de datos' },
    },
  ],
} as const;

export async function seed(sql: Sql): Promise<void> {
  const { defaults } = loadConfig();
  await sql.begin(async (tx) => {
    for (const row of defaultsAsSettings(defaults)) {
      await tx`insert into settings (key, value, updated_by)
               values (${row.key}, ${tx.json(row.value as never)}, 'seed')
               on conflict (key) do nothing`;
    }
    await tx`insert into kill_switch (id, engaged) values (1, false) on conflict (id) do nothing`;
    for (const r of TAX_RULE_PLACEHOLDERS) {
      await tx`insert into tax_rules (id, code, kind, rate, applies_to, recoverable, valid_from, notes)
               values (${newId()}, ${r.code}, ${r.kind}, ${r.rate}, ${r.appliesTo}, false, '2026-01-01', ${r.notes})
               on conflict (code) do nothing`;
    }
    for (const period of ['day', 'month'] as const) {
      await tx`insert into budget_policies (id, scope, scope_id, period, cap_cents, currency, active, created_by)
               select ${newId()}, 'global', null, ${period}, 0, 'ARS', true, 'seed'
               where not exists (
                 select 1 from budget_policies where scope = 'global' and scope_id is null and period = ${period}
               )`;
    }
    if (defaults.cadence.max_active_brands === 1) {
      const id = newId();
      const [b] = await tx<{ id: string }[]>`
        insert into brands (id, slug, name, status, subdomain, identity, legal_entity)
        values (${id}, ${HOUSE_BRAND.slug}, ${HOUSE_BRAND.name}, 'pending_owner_assets', null,
                ${tx.json(HOUSE_BRAND.identity as never)},
                ${tx.json({ store: 'shopify', seller: 'OWNER_TODO 16' } as never)})
        on conflict (slug) do update set slug = excluded.slug
        returning id`;
      for (const t of HOUSE_BRAND.tasks) {
        const field = {
          ...t.field,
          pattern: '^[0-9]{5,25}$',
          hint: 'sólo números',
          required: true,
        };
        await tx`
          insert into human_tasks (id, kind, title, instructions_md, blocking_entity_type,
                                   blocking_entity_id, dedupe_key, fields)
          values (${newId()}, ${t.kind}, ${t.title}, ${t.instructions_md}, 'brand', ${b!.id},
                  ${`brand:${b!.id}:${t.kind.replace('brand_', '')}`}, ${tx.json([field] as never)})
          on conflict (dedupe_key) where dedupe_key is not null do nothing`;
      }
      // Page and pixel already given by the owner (defaults.seller): load them and close the tasks.
      const { meta_page_id: page, meta_pixel_id: pixel } = defaults.seller;
      if (page && pixel) {
        await tx`update brands set meta_page_id = coalesce(meta_page_id, ${page}),
                                   meta_pixel_id = coalesce(meta_pixel_id, ${pixel}),
                                   status = case when status = 'pending_owner_assets' then 'active' else status end,
                                   updated_at = now()
                 where id = ${b!.id}`;
        await tx`update human_tasks set status = 'done', done_at = now(),
                                        done_note = 'loaded from defaults.yaml (seller)', updated_at = now()
                 where blocking_entity_type = 'brand' and blocking_entity_id = ${b!.id}
                   and kind in ('brand_facebook_page', 'brand_meta_pixel') and status <> 'done'`;
      }
    }
  });
}
