import type { Sql } from 'postgres';
import { cutDecisions, evaluate, type EntityStats, type GovernorPolicy } from '@autonoma/governor';
import type { MetaAds } from './meta-ads.js';
import { recordDecision } from './launch.js';

export interface WatchDeps {
  sql: Sql;
  meta: MetaAds;
  policy: GovernorPolicy;
  correlationId: string;
  now?: () => Date;
}

export interface WatchReport {
  synced: number;
  paused: { id: string; level: string; reason: string }[];
  killSwitch: boolean;
  accountStatus: number;
}

const ymd = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(d);

/** Idempotent upsert of daily ad insights (last 7 days: Meta restates recent days). */
export async function syncInsights(sql: Sql, meta: MetaAds, now: Date): Promise<number> {
  const since = ymd(new Date(now.getTime() - 6 * 86_400_000));
  const rows = await meta.adInsights(since, ymd(now));
  for (const r of rows) {
    await sql`
      insert into ad_insights_daily (date, meta_ad_id, spend_cents, impressions, clicks, link_clicks,
                                     purchases, purchase_value_cents, raw, synced_at)
      values (${r.date}, ${r.adId}, ${r.spendCents}, ${r.impressions}, ${r.clicks}, ${r.linkClicks},
              ${r.purchases}, ${r.purchaseValueCents}, ${sql.json(r.raw as never)}, now())
      on conflict (date, meta_ad_id) do update set spend_cents = excluded.spend_cents,
        impressions = excluded.impressions, clicks = excluded.clicks, link_clicks = excluded.link_clicks,
        purchases = excluded.purchases, purchase_value_cents = excluded.purchase_value_cents,
        raw = excluded.raw, synced_at = now(), updated_at = now()`;
  }
  return rows.length;
}

async function pauseVerified(meta: MetaAds, metaId: string): Promise<boolean> {
  await meta.setStatus(metaId, 'PAUSED');
  return (await meta.read(metaId)).status === 'PAUSED';
}

/**
 * governor-watch (§11.3): sync spend, then cuts and the kill switch — all deterministic. Pauses
 * are always allowed and always read back.
 */
export async function governorWatch(deps: WatchDeps): Promise<WatchReport> {
  const { sql, meta } = deps;
  const now = deps.now?.() ?? new Date();
  const acc = await meta.accountInfo();
  const paused: WatchReport['paused'] = [];

  // Restricted account → automatic kill switch (§11.3).
  if (acc.accountStatus !== 1)
    await sql`update kill_switch set engaged = true, reason = ${`ad account status ${acc.accountStatus}`},
              engaged_at = now(), engaged_by = 'governor-watch', updated_at = now()
              where id = 1 and not engaged`;
  const synced = await syncInsights(sql, meta, now);
  const [ks] = await sql<{ engaged: boolean }[]>`select engaged from kill_switch where id = 1`;
  const killSwitch = ks?.engaged ?? true;

  const active = await sql<{ id: string; meta_campaign_id: string; product_id: string }[]>`
    select id, meta_campaign_id, product_id from campaigns
    where status_desired = 'ACTIVE' and meta_campaign_id is not null`;
  if (killSwitch) {
    for (const c of active) {
      const ok = await pauseVerified(meta, c.meta_campaign_id);
      await sql`update campaigns set status_desired = 'PAUSED', status_effective = ${ok ? 'PAUSED' : 'UNVERIFIED'},
                last_verified_at = now(), updated_at = now() where id = ${c.id}`;
      paused.push({ id: c.id, level: 'campaign', reason: 'kill switch' });
    }
    return { synced, paused, killSwitch, accountStatus: acc.accountStatus };
  }

  const stats = await sql<
    {
      level: 'ad' | 'adset' | 'campaign';
      id: string;
      meta_id: string;
      product_id: string;
      spend: bigint;
      purchases: number;
      status: string;
    }[]
  >`
    with s as (
      select a.id as ad_id, a.meta_ad_id, a.status_desired as ad_status, ad.id as adset_id, ad.meta_adset_id,
             ad.status_desired as adset_status, c.id as campaign_id, c.meta_campaign_id, c.status_desired as c_status,
             c.product_id, coalesce(sum(i.spend_cents), 0)::bigint as spend, coalesce(sum(i.purchases), 0)::int as purchases
      from ads a join adsets ad on ad.id = a.adset_id join campaigns c on c.id = ad.campaign_id
      left join ad_insights_daily i on i.meta_ad_id = a.meta_ad_id
      where c.status_desired = 'ACTIVE' and a.meta_ad_id is not null
      group by a.id, ad.id, c.id)
    select 'ad' as level, ad_id as id, meta_ad_id as meta_id, product_id, spend, purchases, ad_status as status from s
    union all
    select 'adset', adset_id, meta_adset_id, product_id, sum(spend)::bigint, sum(purchases)::int, min(adset_status) from s group by adset_id, meta_adset_id, product_id
    union all
    select 'campaign', campaign_id, meta_campaign_id, product_id, sum(spend)::bigint, sum(purchases)::int, min(c_status) from s group by campaign_id, meta_campaign_id, product_id`;
  const byId = new Map(stats.map((s) => [s.id, s]));
  const entities: EntityStats[] = stats.map((s) => ({
    id: s.id,
    level: s.level,
    productId: s.product_id,
    spendCents: BigInt(s.spend),
    purchases: s.purchases,
    status: s.status,
  }));
  // Product totals include paused history (lifetime spend of the test).
  const prod = await sql<{ product_id: string; spend: bigint; purchases: number }[]>`
    select c.product_id, coalesce(sum(i.spend_cents), 0)::bigint as spend, coalesce(sum(i.purchases), 0)::int as purchases
    from ad_insights_daily i join ads a on a.meta_ad_id = i.meta_ad_id join adsets s on s.id = a.adset_id
    join campaigns c on c.id = s.campaign_id where c.product_id is not null group by c.product_id`;
  const cuts = cutDecisions(deps.policy, entities, {
    spendCents: Object.fromEntries(prod.map((p) => [p.product_id, BigInt(p.spend)])),
    purchases: Object.fromEntries(prod.map((p) => [p.product_id, p.purchases])),
  });
  for (const cut of cuts) {
    const e = byId.get(cut.id)!;
    const req = { kind: 'pause', entityId: e.meta_id } as const;
    await recordDecision(
      sql,
      req,
      evaluate(deps.policy, {} as never, req),
      deps.policy,
      deps.correlationId,
    );
    const ok = await pauseVerified(meta, e.meta_id);
    const eff = ok ? 'PAUSED' : 'UNVERIFIED';
    if (cut.level === 'ad')
      await sql`update ads set status_desired = 'PAUSED', status_effective = ${eff}, updated_at = now() where id = ${cut.id}`;
    else if (cut.level === 'adset')
      await sql`update adsets set status_desired = 'PAUSED', status_effective = ${eff}, updated_at = now() where id = ${cut.id}`;
    else
      await sql`update campaigns set status_desired = 'PAUSED', status_effective = ${eff},
                verification = coalesce(verification, '{}'::jsonb) || ${sql.json({ test_result: cut.endsTest ? 'not_validated' : null, cut: cut.reason } as never)},
                last_verified_at = now(), updated_at = now() where id = ${cut.id}`;
    paused.push({ id: cut.id, level: cut.level, reason: cut.reason });
  }
  return { synced, paused, killSwitch, accountStatus: acc.accountStatus };
}
