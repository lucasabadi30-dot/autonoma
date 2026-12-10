/** What the launcher needs from Meta; MarketingApi (integration-meta) implements it. */
export type EntityStatus = 'ACTIVE' | 'PAUSED';

export interface AccountInfo {
  /** 1 = ACTIVE; anything else cannot spend. */
  accountStatus: number;
  currency: string;
  disableReason: number | null;
}

export interface AdInsightRow {
  adId: string;
  date: string;
  spendCents: bigint;
  impressions: number;
  clicks: number;
  linkClicks: number;
  purchases: number;
  purchaseValueCents: bigint;
  raw: unknown;
}

export interface MetaAds {
  accountInfo(): Promise<AccountInfo>;
  createCampaign(i: { name: string; dailyBudgetCents: bigint }): Promise<string>;
  createAdset(i: {
    campaignId: string;
    name: string;
    pixelId: string;
    country: string;
    minAge: number;
  }): Promise<string>;
  uploadImage(i: { png: Uint8Array; name: string }): Promise<string>;
  createCreative(i: {
    name: string;
    pageId: string;
    link: string;
    message: string;
    headline: string;
    description: string;
    imageHash: string;
  }): Promise<string>;
  /** Upload a video Meta fetches from a URL (POST /act_{id}/advideos file_url); returns its id. */
  uploadVideo(i: { fileUrl: string; name: string }): Promise<string>;
  /** Processing state of an uploaded video ('ready', 'processing', 'error' or 'unknown'). */
  videoStatus(videoId: string): Promise<string>;
  createVideoCreative(i: {
    name: string;
    pageId: string;
    link: string;
    message: string;
    headline: string;
    description: string;
    videoId: string;
    /** Thumbnail from the ad image library. */
    imageHash: string;
  }): Promise<string>;
  createAd(i: { adsetId: string; creativeId: string; name: string }): Promise<string>;
  setStatus(id: string, status: EntityStatus): Promise<void>;
  /** status / effective_status / daily_budget for verification. */
  read(
    id: string,
  ): Promise<{ status: string; effectiveStatus: string; dailyBudgetCents: bigint | null }>;
  /** Daily ad-level insights for the account since a date (YYYY-MM-DD, account timezone). */
  adInsights(since: string, until: string): Promise<AdInsightRow[]>;
}
