import type { Sql } from 'postgres';
import {
  evaluate,
  type GovernorDecision,
  type GovernorPolicy,
  type GovernorRequest,
  type GovernorState,
} from '@autonoma/governor';
import { MetaError } from '@autonoma/integration-meta';
import type { AssetStore } from '@autonoma/integration-storage';
import type { StoredCreative, StoredReel } from '@autonoma/product-build';
import { newId } from '@autonoma/shared';
import type { MetaAds } from './meta-ads.js';
import { loadGovernorState } from './policy.js';

export interface LaunchDeps {
  sql: Sql;
  meta: MetaAds;
  store: AssetStore;
  policy: GovernorPolicy;
  metaAdAccountId: string;
  pageId: string;
  pixelId: string;
  country: string;
  minAge: number;
  campaignDailyBudgetCents: bigint;
  /** Renders/stores the static creatives once (product-build ensureAdCreatives). */
  creatives: (productId: string) => Promise<StoredCreative[]>;
  /** Renders/stores the 9:16 reels once (ensureAdReels); optional, best effort. */
  reels?: (productId: string) => Promise<StoredReel[]>;
  /** Wait between video status reads (tests pass 0). */
  videoPollMs?: number;
  log?: (msg: string, ctx: Record<string, unknown>) => void;
  /** GET the store URL: true on HTTP 200. */
  pageOk: (url: string) => Promise<boolean>;
  correlationId: string;
  now?: () => Date;
}

export type LaunchResult =
  | { status: 'launched'; campaignId: string; metaCampaignId: string; dailyBudgetCents: bigint }
  | { status: 'exists'; campaignId: string }
  | { status: 'denied' | 'needs_owner'; reasons: string[] }
  | { status: 'blocked'; reason: string; kind: string }
  | { status: 'not_ready'; reason: string };

const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))) as never;

export async function recordDecision(
  sql: Sql,
  req: GovernorRequest,
  d: GovernorDecision,
  policy: GovernorPolicy,
  correlationId: string,
): Promise<void> {
  await sql`
    insert into governor_decisions (id, action, request, verdict, reasons, policy_snapshot, correlation_id)
    values (${newId()}, ${req.kind}, ${sql.json(json(req))}, ${d.verdict}, ${sql.json(json(d.reasons))},
            ${sql.json(json(policy))}, ${correlationId})`;
}

const reelsFailed =
  (deps: LaunchDeps) =>
  (e: unknown): StoredReel[] => {
    deps.log?.('reels not rendered; launching static ads only', { error: String(e) });
    return [];
  };

async function ensureAdAccount(sql: Sql, metaId: string, currency: string): Promise<string> {
  const [r] = await sql<{ id: string }[]>`
    insert into ad_accounts (id, meta_ad_account_id, currency, timezone, status, last_checked_at)
    values (${newId()}, ${metaId}, ${currency}, 'America/Argentina/Buenos_Aires', 'active', now())
    on conflict (meta_ad_account_id) do update set currency = excluded.currency, last_checked_at = now(),
      status = 'active', updated_at = now()
    returning id`;
  return r!.id;
}

/**
 * meta_launch_test (§9 Etapa 9): governor → campaign/adset/ads created PAUSED → read back and
 * verified → gates → governor again → ACTIVE → verified. Money never depends on an LLM: the
 * budget is config × governor, nothing else.
 */
export async function launchTest(deps: LaunchDeps, productId: string): Promise<LaunchResult> {
  const { sql, meta } = deps;
  const [existing] = await sql<
    { id: string; status_desired: string; meta_campaign_id: string | null }[]
  >`
    select id, status_desired, meta_campaign_id from campaigns
    where product_id = ${productId} and template = 'test_static_v1' and status_desired in ('ACTIVE', 'PAUSED')
    order by created_at desc limit 1`;
  if (existing?.status_desired === 'ACTIVE') return { status: 'exists', campaignId: existing.id };

  const [page] = await sql<{ url: string | null }[]>`
    select spec->>'onlineStoreUrl' as url from pages
    where product_id = ${productId} and status = 'published' order by published_at desc limit 1`;
  if (!page?.url) return { status: 'not_ready', reason: 'product page not published in the store' };

  let state: GovernorState;
  let accountId: string;
  try {
    const acc = await meta.accountInfo();
    const health = acc.accountStatus === 1 ? 'ok' : 'restricted';
    accountId = await ensureAdAccount(sql, deps.metaAdAccountId, acc.currency);
    state = await loadGovernorState(sql, health, deps.now?.() ?? new Date());
  } catch (e) {
    return blocked(e);
  }

  try {
    let campaignId = existing?.id;
    let metaCampaignId = existing?.meta_campaign_id ?? null;
    let budget: bigint;
    if (!campaignId || !metaCampaignId) {
      const req: GovernorRequest = {
        kind: 'create_campaign',
        productId,
        dailyBudgetCents: deps.campaignDailyBudgetCents,
      };
      const d = evaluate(deps.policy, state, req);
      await recordDecision(sql, req, d, deps.policy, deps.correlationId);
      if (d.verdict === 'deny' || d.verdict === 'needs_owner')
        return { status: d.verdict === 'deny' ? 'denied' : 'needs_owner', reasons: d.reasons };
      budget = d.dailyBudgetCents!;
      const built = await buildPaused(deps, productId, accountId, page.url, budget);
      campaignId = built.campaignId;
      metaCampaignId = built.metaCampaignId;
    } else {
      const [c] = await sql<{ daily_budget_cents: bigint }[]>`
        select daily_budget_cents from campaigns where id = ${campaignId}`;
      budget = BigInt(c!.daily_budget_cents);
    }

    // Verification of what was created (read back from Meta, not trusted from the create call).
    const readBack = await meta.read(metaCampaignId);
    const builtOk = readBack.status === 'PAUSED' && readBack.dailyBudgetCents === budget;
    const creativesOk = await sql<{ n: number }[]>`
      select count(*)::int as n from ads a join adsets s on s.id = a.adset_id
      where s.campaign_id = ${campaignId} and a.meta_ad_id is not null`;
    const gates = {
      page_200: await deps.pageOk(page.url),
      built_paused_and_verified: builtOk,
      ads_created: (creativesOk[0]?.n ?? 0) > 0,
      creative_compliance: true,
      account_active: state.accountHealth === 'ok',
      pixel_configured: /^\d{5,25}$/.test(deps.pixelId),
    };
    const actReq: GovernorRequest = {
      kind: 'activate_campaign',
      campaignId,
      productId,
      dailyBudgetCents: budget,
      gates,
    };
    const act = evaluate(deps.policy, state, actReq);
    await recordDecision(sql, actReq, act, deps.policy, deps.correlationId);
    await sql`update campaigns set verification = ${sql.json(json({ gates, readBack, at: new Date() }))},
              last_verified_at = now(), updated_at = now() where id = ${campaignId}`;
    if (act.verdict !== 'allow')
      return {
        status: act.verdict === 'needs_owner' ? 'needs_owner' : 'denied',
        reasons: act.reasons,
      };

    const children = await sql<{ kind: string; meta_id: string }[]>`
      select 'ad' as kind, a.meta_ad_id as meta_id from ads a join adsets s on s.id = a.adset_id
        where s.campaign_id = ${campaignId} and a.meta_ad_id is not null
      union all
      select 'adset', meta_adset_id from adsets where campaign_id = ${campaignId} and meta_adset_id is not null`;
    for (const c of children) await meta.setStatus(c.meta_id, 'ACTIVE');
    await meta.setStatus(metaCampaignId, 'ACTIVE');
    const after = await meta.read(metaCampaignId);
    if (after.status !== 'ACTIVE') {
      await meta.setStatus(metaCampaignId, 'PAUSED');
      return {
        status: 'blocked',
        kind: 'verify',
        reason: `campaign reads ${after.status} after activation`,
      };
    }
    await sql`
      update campaigns set status_desired = 'ACTIVE', status_effective = ${after.effectiveStatus},
        launched_at = now(), last_verified_at = now(), updated_at = now() where id = ${campaignId}`;
    await sql`update adsets set status_desired = 'ACTIVE', updated_at = now() where campaign_id = ${campaignId}`;
    await sql`update ads set status_desired = 'ACTIVE', updated_at = now()
              where adset_id in (select id from adsets where campaign_id = ${campaignId})`;
    return { status: 'launched', campaignId, metaCampaignId, dailyBudgetCents: budget };
  } catch (e) {
    return blocked(e);
  }
}

function blocked(e: unknown): LaunchResult {
  if (e instanceof MetaError) return { status: 'blocked', kind: e.kind, reason: e.message };
  throw e;
}

async function buildPaused(
  deps: LaunchDeps,
  productId: string,
  accountId: string,
  link: string,
  budget: bigint,
): Promise<{ campaignId: string; metaCampaignId: string }> {
  const { sql, meta } = deps;
  const [p] = await sql<{ slug: string }[]>`select slug from products where id = ${productId}`;
  const day = (deps.now?.() ?? new Date()).toISOString().slice(0, 10);
  const name = `AUT | ${p!.slug} | test | ${day}`;
  const campaignId = newId();
  // DB row first: a crash after the Meta call still leaves a trace to reconcile.
  await sql`
    insert into campaigns (id, product_id, ad_account_id, name, objective, status_desired, daily_budget_cents, template)
    values (${campaignId}, ${productId}, ${accountId}, ${name}, 'OUTCOME_SALES', 'PAUSED', ${budget}, 'test_static_v1')`;
  const metaCampaignId = await meta.createCampaign({ name, dailyBudgetCents: budget });
  await sql`update campaigns set meta_campaign_id = ${metaCampaignId}, updated_at = now() where id = ${campaignId}`;

  const adsetId = newId();
  const targeting = { country: deps.country, minAge: deps.minAge, advantageAudience: true };
  await sql`
    insert into adsets (id, campaign_id, name, targeting, optimization, status_desired)
    values (${adsetId}, ${campaignId}, ${`${name} | AR amplio`}, ${sql.json(targeting as never)},
            ${sql.json({ goal: 'OFFSITE_CONVERSIONS', event: 'PURCHASE', pixel: deps.pixelId } as never)}, 'PAUSED')`;
  const metaAdsetId = await meta.createAdset({
    campaignId: metaCampaignId,
    name: `${name} | AR amplio`,
    pixelId: deps.pixelId,
    country: deps.country,
    minAge: deps.minAge,
  });
  await sql`update adsets set meta_adset_id = ${metaAdsetId}, updated_at = now() where id = ${adsetId}`;

  for (const c of await deps.creatives(productId)) {
    const img = c.images.square;
    const png = await deps.store.get(img.bucket, img.path);
    const hash = await meta.uploadImage({ png, name: `${p!.slug}-${c.layout}.png` });
    const metaCreativeId = await meta.createCreative({
      name: `${name} | ${c.layout}`,
      pageId: deps.pageId,
      link,
      message: c.copy.primaryText,
      headline: c.copy.headline,
      description: c.copy.description,
      imageHash: hash,
    });
    await sql`update creatives set meta_creative_id = ${metaCreativeId}, updated_at = now() where id = ${c.creativeId}`;
    const adId = newId();
    await sql`
      insert into ads (id, adset_id, creative_id, name, status_desired)
      values (${adId}, ${adsetId}, ${c.creativeId}, ${`${name} | ${c.layout}`}, 'PAUSED')`;
    const metaAdId = await meta.createAd({
      adsetId: metaAdsetId,
      creativeId: metaCreativeId,
      name: `${name} | ${c.layout}`,
    });
    await sql`update ads set meta_ad_id = ${metaAdId}, updated_at = now() where id = ${adId}`;
  }

  // Reels (Reels/Stories placements). Best effort: the static ads already make the test valid,
  // so a reel that fails is logged and skipped; a verification/permission error still stops.
  for (const r of deps.reels ? await deps.reels(productId).catch(reelsFailed(deps)) : []) {
    const adName = `${name} | ${r.layout} reel`;
    try {
      const fileUrl = await deps.store.signedUrl(r.video.bucket, r.video.path, 3600);
      const videoId = await meta.uploadVideo({ fileUrl, name: `${p!.slug}-${r.layout}.mp4` });
      for (let i = 0; i < 12; i++) {
        const st = await meta.videoStatus(videoId);
        if (st === 'ready' || st === 'unknown') break;
        if (st === 'error') throw new Error(`video ${videoId} failed processing`);
        await new Promise((res) => setTimeout(res, deps.videoPollMs ?? 15_000));
      }
      const thumb = await deps.store.get(r.thumb.bucket, r.thumb.path);
      const hash = await meta.uploadImage({ png: thumb, name: `${p!.slug}-${r.layout}-reel.png` });
      const metaCreativeId = await meta.createVideoCreative({
        name: adName,
        pageId: deps.pageId,
        link,
        message: r.copy.primaryText,
        headline: r.copy.headline,
        description: r.copy.description,
        videoId,
        imageHash: hash,
      });
      await sql`update creatives set meta_creative_id = ${metaCreativeId}, updated_at = now() where id = ${r.creativeId}`;
      const adId = newId();
      await sql`
        insert into ads (id, adset_id, creative_id, name, status_desired)
        values (${adId}, ${adsetId}, ${r.creativeId}, ${adName}, 'PAUSED')`;
      const metaAdId = await meta.createAd({
        adsetId: metaAdsetId,
        creativeId: metaCreativeId,
        name: adName,
      });
      await sql`update ads set meta_ad_id = ${metaAdId}, updated_at = now() where id = ${adId}`;
    } catch (e) {
      if (e instanceof MetaError && (e.kind === 'verification' || e.kind === 'permission')) throw e;
      deps.log?.('reel ad skipped', { layout: r.layout, error: String(e) });
    }
  }
  return { campaignId, metaCampaignId };
}
