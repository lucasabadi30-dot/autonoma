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
  });
}
