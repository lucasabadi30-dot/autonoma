import { MetaClient, type MetaClientConfig } from './client.js';

/**
 * Marketing API calls used by @autonoma/ads (docs/integrations/meta.md, verified 2026-12-10).
 * Structurally implements the MetaAds interface of @autonoma/ads (no import cycle).
 */
const PURCHASE_TYPES = ['offsite_conversion.fb_pixel_purchase', 'omni_purchase', 'purchase'];

/** "12.34" (account currency) → 1234n. */
export function toCents(v: unknown): bigint {
  const s = typeof v === 'number' ? v.toFixed(2) : typeof v === 'string' ? v : '0';
  const m = /^(\d+)(?:\.(\d{1,2})\d*)?$/.exec(s.trim());
  if (!m) return 0n;
  return BigInt(m[1]!) * 100n + BigInt((m[2] ?? '0').padEnd(2, '0'));
}

type Action = { action_type: string; value: string };
const pick = (xs: Action[] | undefined): string | undefined => {
  for (const t of PURCHASE_TYPES) {
    const a = xs?.find((x) => x.action_type === t);
    if (a) return a.value;
  }
  return undefined;
};

export class MarketingApi {
  readonly api: MetaClient;
  constructor(cfg: MetaClientConfig) {
    this.api = new MetaClient(cfg);
  }
  get account(): string {
    return this.api.account;
  }

  async accountInfo() {
    const r = await this.api.call<{
      account_status: number;
      currency: string;
      disable_reason?: number;
    }>('GET', this.api.account, { fields: 'account_status,currency,disable_reason' });
    return {
      accountStatus: r.account_status,
      currency: r.currency,
      disableReason: r.disable_reason ?? null,
    };
  }

  async createCampaign(i: { name: string; dailyBudgetCents: bigint }): Promise<string> {
    const r = await this.api.call<{ id: string }>('POST', `${this.api.account}/campaigns`, {
      name: i.name,
      objective: 'OUTCOME_SALES',
      status: 'PAUSED',
      buying_type: 'AUCTION',
      special_ad_categories: [],
      daily_budget: i.dailyBudgetCents.toString(),
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
    });
    return r.id;
  }

  async createAdset(i: {
    campaignId: string;
    name: string;
    pixelId: string;
    country: string;
    minAge: number;
  }) {
    const r = await this.api.call<{ id: string }>('POST', `${this.api.account}/adsets`, {
      name: i.name,
      campaign_id: i.campaignId,
      status: 'PAUSED',
      optimization_goal: 'OFFSITE_CONVERSIONS',
      billing_event: 'IMPRESSIONS',
      destination_type: 'WEBSITE',
      promoted_object: { pixel_id: i.pixelId, custom_event_type: 'PURCHASE' },
      targeting: {
        geo_locations: { countries: [i.country] },
        age_min: Math.min(Math.max(i.minAge, 18), 25),
        targeting_automation: { advantage_audience: 1 },
      },
    });
    return r.id;
  }

  async uploadImage(i: { png: Uint8Array; name: string }): Promise<string> {
    const r = await this.api.call<{ images: Record<string, { hash: string }> }>(
      'POST',
      `${this.api.account}/adimages`,
      { bytes: Buffer.from(i.png).toString('base64'), name: i.name },
    );
    const first = Object.values(r.images ?? {})[0];
    if (!first?.hash) throw new Error('adimages response without hash');
    return first.hash;
  }

  async createCreative(i: {
    name: string;
    pageId: string;
    link: string;
    message: string;
    headline: string;
    description: string;
    imageHash: string;
  }): Promise<string> {
    const r = await this.api.call<{ id: string }>('POST', `${this.api.account}/adcreatives`, {
      name: i.name,
      object_story_spec: {
        page_id: i.pageId,
        link_data: {
          link: i.link,
          message: i.message,
          name: i.headline,
          description: i.description,
          image_hash: i.imageHash,
          call_to_action: { type: 'SHOP_NOW', value: { link: i.link } },
        },
      },
    });
    return r.id;
  }

  async createAd(i: { adsetId: string; creativeId: string; name: string }): Promise<string> {
    const r = await this.api.call<{ id: string }>('POST', `${this.api.account}/ads`, {
      name: i.name,
      adset_id: i.adsetId,
      creative: { creative_id: i.creativeId },
      status: 'PAUSED',
    });
    return r.id;
  }

  async setStatus(id: string, status: 'ACTIVE' | 'PAUSED'): Promise<void> {
    await this.api.call('POST', id, { status });
  }

  async uploadVideo(i: { fileUrl: string; name: string }): Promise<string> {
    const r = await this.api.call<{ id?: string; video_id?: string }>(
      'POST',
      `${this.api.account}/advideos`,
      { file_url: i.fileUrl, name: i.name },
    );
    const id = r.id ?? r.video_id;
    if (!id) throw new Error('advideos response without id');
    return id;
  }

  /** Not in the reference Meta documents for /video: read defensively, 'unknown' when absent. */
  async videoStatus(videoId: string): Promise<string> {
    const r = await this.api.call<{ status?: { video_status?: string } }>('GET', videoId, {
      fields: 'status',
    });
    return r.status?.video_status ?? 'unknown';
  }

  async createVideoCreative(i: {
    name: string;
    pageId: string;
    link: string;
    message: string;
    headline: string;
    description: string;
    videoId: string;
    imageHash: string;
  }): Promise<string> {
    const r = await this.api.call<{ id: string }>('POST', `${this.api.account}/adcreatives`, {
      name: i.name,
      object_story_spec: {
        page_id: i.pageId,
        video_data: {
          video_id: i.videoId,
          image_hash: i.imageHash,
          message: i.message,
          title: i.headline,
          link_description: i.description,
          call_to_action: { type: 'SHOP_NOW', value: { link: i.link } },
        },
      },
    });
    return r.id;
  }

  async read(id: string) {
    const r = await this.api.call<{
      status: string;
      effective_status: string;
      daily_budget?: string;
    }>('GET', id, { fields: 'status,effective_status,daily_budget' });
    return {
      status: r.status,
      effectiveStatus: r.effective_status,
      dailyBudgetCents: r.daily_budget ? BigInt(r.daily_budget) : null,
    };
  }

  async adInsights(since: string, until: string) {
    type Row = {
      ad_id: string;
      date_start: string;
      spend?: string;
      impressions?: string;
      clicks?: string;
      inline_link_clicks?: string;
      actions?: Action[];
      action_values?: Action[];
    };
    const out = [];
    let after: string | undefined;
    for (let page = 0; page < 50; page++) {
      const r = await this.api.call<{
        data: Row[];
        paging?: { cursors?: { after?: string }; next?: string };
      }>('GET', `${this.api.account}/insights`, {
        level: 'ad',
        time_increment: 1,
        time_range: { since, until },
        fields: 'ad_id,spend,impressions,clicks,inline_link_clicks,actions,action_values',
        limit: 500,
        after,
      });
      for (const x of r.data) {
        out.push({
          adId: x.ad_id,
          date: x.date_start,
          spendCents: toCents(x.spend),
          impressions: Number(x.impressions ?? 0),
          clicks: Number(x.clicks ?? 0),
          linkClicks: Number(x.inline_link_clicks ?? 0),
          purchases: Math.round(Number(pick(x.actions) ?? 0)),
          purchaseValueCents: toCents(pick(x.action_values) ?? '0'),
          raw: x,
        });
      }
      after = r.paging?.next ? r.paging.cursors?.after : undefined;
      if (!after) break;
    }
    return out;
  }
}

/** META_SYSTEM_USER_TOKEN + META_AD_ACCOUNT_ID (+ META_APP_SECRET for appsecret_proof). */
export function marketingApiFromEnv(env: NodeJS.ProcessEnv = process.env): MarketingApi | null {
  const token = env.META_SYSTEM_USER_TOKEN;
  const acc = env.META_AD_ACCOUNT_ID;
  if (!token || !acc) return null;
  return new MarketingApi({ token, adAccountId: acc, appSecret: env.META_APP_SECRET });
}
