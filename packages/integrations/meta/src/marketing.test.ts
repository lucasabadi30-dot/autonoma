import { describe, expect, it } from 'vitest';
import { MetaError } from './client.js';
import { MarketingApi, toCents } from './marketing.js';

function fake(responses: unknown[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift();
    if (r instanceof Response) return r;
    return new Response(JSON.stringify(r), { status: 200 });
  }) as typeof fetch;
  return { calls, f };
}

describe('MarketingApi', () => {
  it('creates a PAUSED CBO sales campaign with the token only in the header', async () => {
    const { calls, f } = fake([{ id: '123' }]);
    const api = new MarketingApi({
      token: 'SECRET',
      adAccountId: '1086802057735807',
      appSecret: 's',
      fetch: f,
    });
    expect(await api.createCampaign({ name: 'n', dailyBudgetCents: 1000n })).toBe('123');
    const c = calls[0]!;
    expect(c.url).toBe('https://graph.facebook.com/v26.0/act_1086802057735807/campaigns');
    expect(c.url).not.toContain('SECRET');
    const body = new URLSearchParams(String(c.init.body));
    expect(body.get('status')).toBe('PAUSED');
    expect(body.get('objective')).toBe('OUTCOME_SALES');
    expect(body.get('daily_budget')).toBe('1000');
    expect(body.get('special_ad_categories')).toBe('[]');
    expect(body.get('bid_strategy')).toBe('LOWEST_COST_WITHOUT_CAP');
    expect(body.get('appsecret_proof')).toMatch(/^[0-9a-f]{64}$/);
    expect((c.init.headers as Record<string, string>).authorization).toBe('Bearer SECRET');
  });

  it('reads purchases and spend from insights in cents', async () => {
    const { f } = fake([
      {
        data: [
          {
            ad_id: '9',
            date_start: '2026-12-10',
            spend: '12.5',
            impressions: '1000',
            clicks: '30',
            inline_link_clicks: '20',
            actions: [{ action_type: 'offsite_conversion.fb_pixel_purchase', value: '2' }],
            action_values: [
              { action_type: 'offsite_conversion.fb_pixel_purchase', value: '24.10' },
            ],
          },
        ],
      },
    ]);
    const api = new MarketingApi({ token: 't', adAccountId: 'act_1086802057735807', fetch: f });
    const [r] = await api.adInsights('2026-12-04', '2026-12-10');
    expect(r).toMatchObject({
      spendCents: 1250n,
      purchases: 2,
      purchaseValueCents: 2410n,
      linkClicks: 20,
    });
    expect(toCents('0.07')).toBe(7n);
  });

  it('classifies throttling and errors without leaking the token', async () => {
    const { f } = fake([
      new Response(
        JSON.stringify({
          error: { message: 'User request limit reached', code: 17, error_subcode: 2446079 },
        }),
        { status: 400 },
      ),
    ]);
    const api = new MarketingApi({ token: 'SECRET', adAccountId: '1086802057735807', fetch: f });
    const e = await api.read('1').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(MetaError);
    expect((e as MetaError).kind).toBe('throttled');
    expect((e as MetaError).message).not.toContain('SECRET');
  });
});
