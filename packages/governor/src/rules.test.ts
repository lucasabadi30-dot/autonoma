import { describe, expect, it } from 'vitest';
import {
  breakevenCpaCents,
  cutDecisions,
  evaluate,
  testCapCents,
  type GovernorPolicy,
  type GovernorState,
} from './rules.js';

const P: GovernorPolicy = {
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
const NOW = Date.UTC(2026, 11, 10, 12);
const S = (o: Partial<GovernorState> = {}): GovernorState => ({
  killSwitch: false,
  active: [],
  monthToDateSpendCents: 0n,
  daysLeftInMonth: 22,
  campaignsCreatedToday: 0,
  productSpendCents: {},
  productPurchases: {},
  accountHealth: 'ok',
  lastBudgetChangeAt: {},
  now: NOW,
  ...o,
});
const create = (cents: bigint, productId = 'p1') =>
  ({ kind: 'create_campaign', productId, dailyBudgetCents: cents }) as const;

describe('evaluate', () => {
  it('allows a campaign within all caps', () => {
    expect(evaluate(P, S(), create(1000n))).toMatchObject({
      verdict: 'allow',
      dailyBudgetCents: 1000n,
    });
  });

  it('kill switch denies spend but never a pause', () => {
    expect(evaluate(P, S({ killSwitch: true }), create(1000n)).verdict).toBe('deny');
    expect(evaluate(P, S({ killSwitch: true }), { kind: 'pause', entityId: 'x' }).verdict).toBe(
      'allow',
    );
  });

  it('denies when the ad account is not usable', () => {
    expect(
      evaluate(P, S({ accountHealth: 'needs_verification' }), create(1000n)).reasons[0],
    ).toMatch(/needs_verification/);
  });

  it('shrinks to the daily cap room, denies when none is left (USD 20/day)', () => {
    const active = [{ campaignId: 'c1', productId: 'p0', dailyBudgetCents: 1500n }];
    expect(evaluate(P, S({ active }), create(1000n))).toMatchObject({
      verdict: 'allow_with_changes',
      dailyBudgetCents: 500n,
    });
    const full = [{ campaignId: 'c1', productId: 'p0', dailyBudgetCents: 1950n }];
    expect(evaluate(P, S({ active: full }), create(1000n)).verdict).toBe('deny');
  });

  it('respects the monthly projection', () => {
    expect(
      evaluate(P, S({ monthToDateSpendCents: 59000n, daysLeftInMonth: 2 }), create(1000n)),
    ).toMatchObject({
      verdict: 'allow_with_changes',
      dailyBudgetCents: 500n,
    });
    expect(evaluate(P, S({ monthToDateSpendCents: 59950n }), create(1000n)).verdict).toBe('deny');
  });

  it('limits new campaigns per day and concurrent tests', () => {
    expect(evaluate(P, S({ campaignsCreatedToday: 2 }), create(500n)).verdict).toBe('deny');
    const active = Array.from({ length: 6 }, (_, i) => ({
      campaignId: `c${i}`,
      productId: `p${i + 10}`,
      dailyBudgetCents: 100n,
    }));
    const r = evaluate(P, S({ active }), {
      kind: 'activate_campaign',
      campaignId: 'new',
      productId: 'p1',
      dailyBudgetCents: 100n,
      gates: { page: true },
    });
    expect(r.reasons[0]).toMatch(/concurrent/);
  });

  it('activation needs every gate green', () => {
    const r = evaluate(P, S(), {
      kind: 'activate_campaign',
      campaignId: 'c1',
      productId: 'p1',
      dailyBudgetCents: 1000n,
      gates: { page_200: true, creative_compliance: false },
    });
    expect(r).toMatchObject({ verdict: 'deny' });
    expect(r.reasons[0]).toContain('creative_compliance');
  });

  it('caps budget increases at +30% and one per 24 h', () => {
    const base = {
      kind: 'change_budget',
      campaignId: 'c1',
      productId: 'p1',
      fromCents: 1000n,
    } as const;
    const active = [{ campaignId: 'c1', productId: 'p1', dailyBudgetCents: 1000n }];
    expect(evaluate(P, S({ active }), { ...base, toCents: 1300n }).verdict).toBe('allow');
    expect(evaluate(P, S({ active }), { ...base, toCents: 1400n }).verdict).toBe('deny');
    expect(
      evaluate(P, S({ active, lastBudgetChangeAt: { c1: NOW - 3_600_000 } }), {
        ...base,
        toCents: 1100n,
      }).verdict,
    ).toBe('deny');
    expect(evaluate(P, S({ active }), { ...base, toCents: 500n }).verdict).toBe('allow');
  });

  it('stops a product at its test cap, extends it with a good CPA', () => {
    expect(evaluate(P, S({ productSpendCents: { p1: 2580n } }), create(500n)).verdict).toBe('deny');
    expect(testCapCents(P, 2580n, 0)).toBe(2580n);
    expect(testCapCents(P, 2580n, 3)).toBe(5160n);
    expect(testCapCents(P, 2580n, 1)).toBe(2580n);
  });

  it('asks the owner above the approval threshold and denies non-positive budgets', () => {
    const big = { ...P, dailyCapCents: 50000n, monthlyCapCents: 10_000_000n };
    expect(evaluate(big, S(), create(20000n)).verdict).toBe('needs_owner');
    expect(evaluate(P, S(), create(0n)).verdict).toBe('deny');
  });
});

describe('cutDecisions', () => {
  const e = (o: Partial<Parameters<typeof cutDecisions>[1][number]>) => ({
    id: 'x',
    level: 'ad' as const,
    productId: 'p1',
    spendCents: 0n,
    purchases: 0,
    status: 'ACTIVE',
    ...o,
  });
  it('pauses ads and adsets that burned their multiple without sales', () => {
    const cuts = cutDecisions(
      P,
      [
        e({ id: 'a1', spendCents: 1290n }),
        e({ id: 'a2', spendCents: 1289n }),
        e({ id: 'a3', spendCents: 5000n, purchases: 1 }),
        e({ id: 's1', level: 'adset', spendCents: 1720n }),
        e({ id: 'a4', spendCents: 9000n, status: 'PAUSED' }),
      ],
      { spendCents: {}, purchases: {} },
    );
    expect(cuts.map((c) => c.id)).toEqual(['a1', 's1']);
  });

  it('ends a product test at the kill multiple or at the cap', () => {
    const c = e({ id: 'c1', level: 'campaign' });
    expect(cutDecisions(P, [c], { spendCents: { p1: 2150n }, purchases: {} })[0]).toMatchObject({
      endsTest: true,
    });
    expect(cutDecisions(P, [c], { spendCents: { p1: 2149n }, purchases: {} })).toEqual([]);
    expect(
      cutDecisions(P, [c], { spendCents: { p1: 5160n }, purchases: { p1: 3 } })[0]?.reason,
    ).toMatch(/cap/);
  });
});

describe('breakevenCpaCents', () => {
  it('matches the §11.5 reference (~USD 8.6)', () => {
    const c = breakevenCpaCents({
      priceArs: 19900,
      feeRates: [0.0785, 0.03],
      arsPerAccountUnit: 1700,
      adTaxRate: 0.21,
    });
    expect(Number(c)).toBeGreaterThan(850);
    expect(Number(c)).toBeLessThan(875);
  });
});
