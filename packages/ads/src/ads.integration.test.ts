import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '@autonoma/db/testing';
import type { GovernorPolicy } from '@autonoma/governor';
import { MetaError } from '@autonoma/integration-meta';
import type { AssetStore } from '@autonoma/integration-storage';
import type { StoredCreative } from '@autonoma/product-build';
import { newId } from '@autonoma/shared';
import { launchTest, type LaunchDeps } from './launch.js';
import type { AdInsightRow, MetaAds } from './meta-ads.js';
import { governorWatch } from './watch.js';

const run = process.env.TEST_DATABASE_URL ? describe : describe.skip;

let seq = 0;
class FakeMeta implements MetaAds {
  status = new Map<string, string>();
  budgets = new Map<string, bigint>();
  insights: AdInsightRow[] = [];
  accountStatus = 1;
  failCreate: MetaError | null = null;
  calls: string[] = [];
  private id(p: string) {
    return `${p}${++seq}`;
  }
  async accountInfo() {
    return { accountStatus: this.accountStatus, currency: 'USD', disableReason: null };
  }
  async createCampaign(i: { name: string; dailyBudgetCents: bigint }) {
    if (this.failCreate) throw this.failCreate;
    const id = this.id('c');
    this.status.set(id, 'PAUSED');
    this.budgets.set(id, i.dailyBudgetCents);
    this.calls.push(`campaign ${i.dailyBudgetCents}`);
    return id;
  }
  async createAdset() {
    const id = this.id('s');
    this.status.set(id, 'PAUSED');
    return id;
  }
  async uploadImage() {
    return this.id('h');
  }
  async createCreative() {
    return this.id('cr');
  }
  videoStates: string[] = ['processing', 'ready'];
  async uploadVideo(i: { fileUrl: string }) {
    this.calls.push(`video ${i.fileUrl}`);
    return this.id('v');
  }
  async videoStatus() {
    return this.videoStates.shift() ?? 'ready';
  }
  async createVideoCreative() {
    return this.id('vcr');
  }
  async createAd() {
    const id = this.id('a');
    this.status.set(id, 'PAUSED');
    return id;
  }
  async setStatus(id: string, s: 'ACTIVE' | 'PAUSED') {
    this.status.set(id, s);
    this.calls.push(`${s} ${id}`);
  }
  async read(id: string) {
    const s = this.status.get(id) ?? 'UNKNOWN';
    return { status: s, effectiveStatus: s, dailyBudgetCents: this.budgets.get(id) ?? null };
  }
  async adInsights() {
    return this.insights;
  }
}

const POLICY: GovernorPolicy = {
  dailyCapCents: 2000n,
  monthlyCapCents: 60000n,
  maxNewCampaignsPerDay: 2,
  maxConcurrentTests: 6,
  maxBudgetIncreasePct24h: 30,
  breakevenCpaCents: 860n,
  testInitialCapMultiple: 3,
  testExtendedCapMultiple: 6,
  testKillMultiple: 2.5,
  killAdSpendMultiple: 1.5,
  killAdsetSpendMultiple: 2,
  ownerApprovalCents: 12000n,
};

run('meta launch + governor-watch (real Postgres, fake Meta)', () => {
  let db: TestDatabase;
  const store: AssetStore = {
    kind: 'fs',
    put: async () => {
      throw new Error('unused');
    },
    get: async () => new Uint8Array([1, 2, 3]),
    signedUrl: async () => 'https://x',
  };
  const product = async (slug: string, published = true) => {
    const id = newId();
    await db.sql`
      insert into products (id, slug, name, promise, audience, status, risk_flags, source_ids)
      values (${id}, ${slug}, ${slug}, 'x', '{}'::jsonb, 'live', '{}', '{}')`;
    if (published)
      await db.sql`
        insert into pages (id, product_id, path, spec, version, status, published_at)
        values (${newId()}, ${id}, ${`/products/${slug}`}, ${db.sql.json({ onlineStoreUrl: `https://dumora.store/products/${slug}` } as never)}, 1, 'published', now())`;
    return id;
  };
  const creative = async (productId: string): Promise<StoredCreative[]> => {
    const id = newId();
    await db.sql`insert into creatives (id, product_id, format, asset_ids, status) values (${id}, ${productId}, 'static', '{}', 'approved')`;
    const copy = {
      layout: 'promise' as const,
      hook: 'h',
      bullets: [],
      primaryText: 't',
      headline: 'h',
      description: 'd',
    };
    const img = { bucket: 'products', path: 'p.png' };
    return [{ creativeId: id, layout: 'promise', copy, images: { square: img, story: img } }];
  };
  const deps = (meta: FakeMeta, o: Partial<LaunchDeps> = {}): LaunchDeps => ({
    sql: db.sql,
    meta,
    store,
    policy: POLICY,
    metaAdAccountId: '1086802057735807',
    pageId: '1429310930272230',
    pixelId: '1189512626834780',
    country: 'AR',
    minAge: 18,
    campaignDailyBudgetCents: 1000n,
    creatives: creative,
    pageOk: async () => true,
    correlationId: 'test',
    ...o,
  });

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.sql`insert into kill_switch (id, engaged) values (1, false) on conflict (id) do update set engaged = false`;
  });
  afterAll(async () => {
    await db?.drop();
  });

  it('creates PAUSED, verifies, then activates within the cap', async () => {
    const meta = new FakeMeta();
    const pid = await product('presupuesto');
    const r = await launchTest(deps(meta), pid);
    expect(r).toMatchObject({ status: 'launched', dailyBudgetCents: 1000n });
    expect(meta.calls[0]).toBe('campaign 1000');
    expect(meta.calls.at(-1)).toMatch(/^ACTIVE c/);
    const [c] =
      await db.sql`select status_desired, verification from campaigns where product_id = ${pid}`;
    expect(c!.status_desired).toBe('ACTIVE');
    const d = await db.sql`select verdict from governor_decisions order by created_at`;
    expect(d.map((x) => x.verdict)).toEqual(['allow', 'allow']);
    expect((await launchTest(deps(meta), pid)).status).toBe('exists');
  });

  it('adds reel ads next to the static ones, and skips a reel that fails', async () => {
    const meta = new FakeMeta();
    const pid = await product('presupuesto-reels');
    const reel = async (productId: string, layout: 'promise' | 'contents') => {
      const id = newId();
      await db.sql`insert into creatives (id, product_id, format, asset_ids, status) values (${id}, ${productId}, 'reel', '{}', 'approved')`;
      const f = { bucket: 'products', path: `${layout}.mp4` };
      const copy = {
        layout,
        hook: 'h',
        bullets: [],
        primaryText: 't',
        headline: 'h',
        description: 'd',
      };
      return { creativeId: id, layout, copy, video: f, thumb: f };
    };
    meta.videoStates = ['processing', 'ready', 'error'];
    const r = await launchTest(
      deps(meta, {
        reels: async (id) => [await reel(id, 'promise'), await reel(id, 'contents')],
        videoPollMs: 0,
        policy: { ...POLICY, maxNewCampaignsPerDay: 10 },
      }),
      pid,
    );
    expect(r.status).toBe('launched');
    expect(meta.calls.filter((c) => c.startsWith('video'))).toHaveLength(2);
    const ads = await db.sql<{ name: string; status_desired: string }[]>`
      select a.name, a.status_desired from ads a join adsets s on s.id = a.adset_id
      join campaigns c on c.id = s.campaign_id where c.product_id = ${pid} order by a.name`;
    expect(ads.map((a) => a.name.split(' | ').at(-1))).toEqual(['promise', 'promise reel']);
    expect(ads.every((a) => a.status_desired === 'ACTIVE')).toBe(true);
    // Out of the way of the budget tests below.
    await db.sql`update campaigns set status_desired = 'PAUSED', created_at = now() - interval '3 days',
                   launched_at = now() - interval '3 days' where product_id = ${pid}`;
  });

  it('shrinks the second campaign to the USD 20/day room and denies a third', async () => {
    const meta = new FakeMeta();
    const p2 = await product('segundo');
    expect(await launchTest(deps(meta, { campaignDailyBudgetCents: 1500n }), p2)).toMatchObject({
      status: 'launched',
      dailyBudgetCents: 1000n,
    });
    const p3 = await product('tercero');
    const r = await launchTest(deps(meta), p3);
    expect(r.status).toBe('denied');
    expect(meta.calls.filter((c) => c.startsWith('campaign'))).toHaveLength(1);
  });

  it('waits when the page is not published, and does not loop on verification errors', async () => {
    const meta = new FakeMeta();
    expect((await launchTest(deps(meta), await product('sin-pagina', false))).status).toBe(
      'not_ready',
    );
    await db.sql`update campaigns set status_desired = 'PAUSED'`;
    meta.failCreate = new MetaError(
      'Meta POST x: verify identity',
      400,
      100,
      null,
      'verification',
      null,
    );
    const many = { ...POLICY, maxNewCampaignsPerDay: 10 };
    const r = await launchTest(deps(meta, { policy: many }), await product('verif'));
    expect(r).toMatchObject({ status: 'blocked', kind: 'verification' });
  });

  it('governor-watch pauses an ad that burned 1.5× CPA with no sales, and the kill switch pauses all', async () => {
    await db.sql`delete from governor_decisions`;
    const meta = new FakeMeta();
    const pid = await product('corte');
    const r = await launchTest(
      deps(meta, { policy: { ...POLICY, maxNewCampaignsPerDay: 10 } }),
      pid,
    );
    expect(r.status).toBe('launched');
    const [ad] = await db.sql<{ id: string; meta_ad_id: string }[]>`
      select a.id, a.meta_ad_id from ads a join adsets s on s.id = a.adset_id join campaigns c on c.id = s.campaign_id
      where c.product_id = ${pid}`;
    meta.insights = [
      {
        adId: ad!.meta_ad_id,
        date: '2026-12-10',
        spendCents: 1300n,
        impressions: 1000,
        clicks: 20,
        linkClicks: 15,
        purchases: 0,
        purchaseValueCents: 0n,
        raw: {},
      },
    ];
    const w = await governorWatch({
      sql: db.sql,
      meta,
      policy: POLICY,
      correlationId: 't',
      now: () => new Date('2026-12-10T15:00:00Z'),
    });
    expect(w.paused.map((p) => p.level)).toContain('ad');
    expect(meta.status.get(ad!.meta_ad_id)).toBe('PAUSED');

    await db.sql`update kill_switch set engaged = true where id = 1`;
    const k = await governorWatch({ sql: db.sql, meta, policy: POLICY, correlationId: 't' });
    expect(k.killSwitch).toBe(true);
    const left =
      await db.sql`select count(*)::int as n from campaigns where status_desired = 'ACTIVE'`;
    expect(left[0]!.n).toBe(0);
  });
});
