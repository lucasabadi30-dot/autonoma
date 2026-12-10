import type { AppConfig } from '@autonoma/config';
import { breakevenCpaCents, type GovernorPolicy } from '@autonoma/governor';
import type { Sql } from 'postgres';
import type { GovernorState } from '@autonoma/governor';

const usd = (n: number) => BigInt(Math.round(n * 100));

/** Policy in USD cents (ad account currency) from defaults.yaml (ADR-0014). */
export function policyFromConfig(d: AppConfig['defaults']): GovernorPolicy {
  const monthly = usd(d.ads.monthly_cap_usd);
  return {
    dailyCapCents: usd(d.ads.daily_cap_usd),
    monthlyCapCents: monthly,
    maxNewCampaignsPerDay: d.governor.max_new_campaigns_per_day,
    maxConcurrentTests: d.cadence.max_concurrent_tests,
    maxBudgetIncreasePct24h: d.governor.max_budget_increase_pct_24h,
    breakevenCpaCents: breakevenCpaCents({
      priceArs: d.pricing.main_price_ars,
      feeRates: d.ads.fee_rates,
      arsPerAccountUnit: d.ads.ars_per_usd,
      adTaxRate: d.ads.ad_tax_rate,
    }),
    testInitialCapMultiple: d.test.initial_cap_multiple,
    testExtendedCapMultiple: d.test.extended_cap_multiple,
    testKillMultiple: d.test.kill_multiple,
    killAdSpendMultiple: d.governor.kill_ad_spend_multiple_of_breakeven_cpa,
    killAdsetSpendMultiple: d.governor.kill_adset_spend_multiple_of_breakeven_cpa,
    ownerApprovalCents:
      (monthly * BigInt(d.budgets.owner_approval_threshold_pct_of_monthly)) / 100n,
  };
}

const TZ = 'America/Argentina/Buenos_Aires';

/** Governor state from the database (spend from synced insights, commitments from campaigns). */
export async function loadGovernorState(
  sql: Sql,
  accountHealth: GovernorState['accountHealth'],
  now = new Date(),
): Promise<GovernorState> {
  const [ks] = await sql<{ engaged: boolean }[]>`select engaged from kill_switch where id = 1`;
  const active = await sql<{ id: string; product_id: string; daily_budget_cents: bigint }[]>`
    select id, product_id, daily_budget_cents from campaigns
    where status_desired = 'ACTIVE' and daily_budget_cents is not null and product_id is not null`;
  const [m] = await sql<{ mtd: bigint; created: number; days_left: number }[]>`
    select
      coalesce((select sum(spend_cents) from ad_insights_daily
                where date >= date_trunc('month', (${now} at time zone ${TZ}))::date), 0)::bigint as mtd,
      (select count(*) from campaigns
        where (created_at at time zone ${TZ})::date = (${now} at time zone ${TZ})::date)::int as created,
      (extract(day from (date_trunc('month', (${now} at time zone ${TZ})) + interval '1 month - 1 day'))
        - extract(day from (${now} at time zone ${TZ})) + 1)::int as days_left`;
  const per = await sql<{ product_id: string; spend: bigint; purchases: number }[]>`
    select c.product_id, coalesce(sum(i.spend_cents), 0)::bigint as spend,
           coalesce(sum(i.purchases), 0)::int as purchases
    from ad_insights_daily i
    join ads a on a.meta_ad_id = i.meta_ad_id
    join adsets s on s.id = a.adset_id
    join campaigns c on c.id = s.campaign_id
    where c.product_id is not null
    group by c.product_id`;
  return {
    killSwitch: ks?.engaged ?? true,
    active: active.map((a) => ({
      campaignId: a.id,
      productId: a.product_id,
      dailyBudgetCents: BigInt(a.daily_budget_cents),
    })),
    monthToDateSpendCents: BigInt(m?.mtd ?? 0),
    daysLeftInMonth: m?.days_left ?? 1,
    campaignsCreatedToday: m?.created ?? 0,
    productSpendCents: Object.fromEntries(per.map((r) => [r.product_id, BigInt(r.spend)])),
    productPurchases: Object.fromEntries(per.map((r) => [r.product_id, r.purchases])),
    accountHealth,
    lastBudgetChangeAt: {},
    now: now.getTime(),
  };
}
