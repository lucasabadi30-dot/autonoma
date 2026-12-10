/**
 * Spend governor (PROMPT_MAESTRO §11): pure functions, no I/O. All money in integer minor units
 * of the ad account currency (USD cents for act_1086802057735807). The LLM never decides money:
 * every spend or publish action goes through evaluate(), and cuts come from cutDecisions().
 */

export interface GovernorPolicy {
  /** Owner cap: Σ active daily budgets ≤ this (USD 20/day, Dueño 2026-12-10). */
  dailyCapCents: bigint;
  monthlyCapCents: bigint;
  maxNewCampaignsPerDay: number;
  maxConcurrentTests: number;
  maxBudgetIncreasePct24h: number;
  /** Break-even CPA in account currency (§11.5). */
  breakevenCpaCents: bigint;
  testInitialCapMultiple: number;
  testExtendedCapMultiple: number;
  testKillMultiple: number;
  killAdSpendMultiple: number;
  killAdsetSpendMultiple: number;
  /** Any single action committing more than this needs the owner (§11.2.10). */
  ownerApprovalCents: bigint;
}

export interface ActiveCampaign {
  campaignId: string;
  productId: string;
  dailyBudgetCents: bigint;
}

export interface GovernorState {
  killSwitch: boolean;
  /** ACTIVE (or being activated) campaigns with their daily budgets. */
  active: ActiveCampaign[];
  monthToDateSpendCents: bigint;
  /** Days left in the month including today (≥ 1). */
  daysLeftInMonth: number;
  campaignsCreatedToday: number;
  /** Lifetime spend per product. */
  productSpendCents: Record<string, bigint>;
  /** Purchases attributed per product (for the test cap extension). */
  productPurchases: Record<string, number>;
  /** 'ok' or the reason the ad account cannot spend. */
  accountHealth: 'ok' | 'restricted' | 'needs_verification' | 'unknown';
  /** Last budget change per campaign (ms epoch) for the 24 h rule. */
  lastBudgetChangeAt: Record<string, number>;
  now: number;
}

export type GovernorRequest =
  | { kind: 'create_campaign'; productId: string; dailyBudgetCents: bigint }
  | {
      kind: 'activate_campaign';
      campaignId: string;
      productId: string;
      dailyBudgetCents: bigint;
      /** §11.2.7 gates: every one must be true. */
      gates: Record<string, boolean>;
    }
  | {
      kind: 'change_budget';
      campaignId: string;
      productId: string;
      fromCents: bigint;
      toCents: bigint;
    }
  | { kind: 'pause'; entityId: string };

export type Verdict = 'allow' | 'deny' | 'allow_with_changes' | 'needs_owner';

export interface GovernorDecision {
  verdict: Verdict;
  reasons: string[];
  /** For allow_with_changes: the budget actually allowed. */
  dailyBudgetCents?: bigint;
}

const DAY_MS = 86_400_000;
const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n);
const mulF = (c: bigint, f: number) => (c * BigInt(Math.round(f * 1000))) / 1000n;

/** Lifetime spend allowed for a product's test (§11.5). */
export function testCapCents(p: GovernorPolicy, productSpend: bigint, purchases: number): bigint {
  const initial = mulF(p.breakevenCpaCents, p.testInitialCapMultiple);
  if (purchases === 0) return initial;
  const cpa = productSpend / BigInt(purchases);
  return cpa <= mulF(p.breakevenCpaCents, 1.5)
    ? mulF(p.breakevenCpaCents, p.testExtendedCapMultiple)
    : initial;
}

export function evaluate(
  p: GovernorPolicy,
  s: GovernorState,
  r: GovernorRequest,
): GovernorDecision {
  // Pausing always reduces risk: never blocked.
  if (r.kind === 'pause') return { verdict: 'allow', reasons: ['pause reduces spend'] };

  const reasons: string[] = [];
  if (s.killSwitch) return { verdict: 'deny', reasons: ['kill switch engaged'] };
  if (s.accountHealth !== 'ok')
    return { verdict: 'deny', reasons: [`ad account not usable: ${s.accountHealth}`] };

  const others = s.active.filter((a) => !('campaignId' in r) || a.campaignId !== r.campaignId);
  const committed = sum(others.map((a) => a.dailyBudgetCents));
  const requested = r.kind === 'change_budget' ? r.toCents : r.dailyBudgetCents;
  if (requested <= 0n) return { verdict: 'deny', reasons: ['budget must be positive'] };

  if (r.kind === 'create_campaign' && s.campaignsCreatedToday >= p.maxNewCampaignsPerDay)
    return { verdict: 'deny', reasons: [`max ${p.maxNewCampaignsPerDay} new campaigns per day`] };

  if (r.kind === 'activate_campaign') {
    const failed = Object.entries(r.gates)
      .filter(([, ok]) => !ok)
      .map(([g]) => g);
    if (failed.length)
      return { verdict: 'deny', reasons: [`gates not green: ${failed.join(', ')}`] };
    const testsRunning = new Set(others.map((a) => a.productId));
    if (!testsRunning.has(r.productId) && testsRunning.size >= p.maxConcurrentTests)
      return { verdict: 'deny', reasons: [`max ${p.maxConcurrentTests} concurrent tests`] };
  }

  if (r.kind === 'change_budget') {
    const last = s.lastBudgetChangeAt[r.campaignId];
    if (r.toCents > r.fromCents) {
      if (last !== undefined && s.now - last < DAY_MS)
        return { verdict: 'deny', reasons: ['one budget increase per campaign every 24 h'] };
      const max = r.fromCents + mulF(r.fromCents, p.maxBudgetIncreasePct24h / 100);
      if (r.toCents > max)
        return {
          verdict: 'deny',
          reasons: [`increase above +${p.maxBudgetIncreasePct24h}% in 24 h`],
        };
    }
  }

  // Product test cap: no spend once the product exhausted it.
  const productId = r.productId;
  const spent = s.productSpendCents[productId] ?? 0n;
  const cap = testCapCents(p, spent, s.productPurchases[productId] ?? 0);
  if (spent >= cap)
    return { verdict: 'deny', reasons: [`product test cap reached (${spent} ≥ ${cap})`] };

  // Global daily cap: shrink to what is left rather than deny, if something meaningful remains.
  let allowed = requested;
  const roomDaily = p.dailyCapCents - committed;
  if (roomDaily < 100n)
    return { verdict: 'deny', reasons: [`daily cap reached (${committed} of ${p.dailyCapCents})`] };
  if (allowed > roomDaily) {
    allowed = roomDaily;
    reasons.push(`budget reduced to daily cap room ${roomDaily}`);
  }

  // Monthly projection: MTD + days left × (committed + allowed) ≤ monthly cap.
  const roomMonthly = p.monthlyCapCents - s.monthToDateSpendCents;
  const perDayMonthly = roomMonthly / BigInt(Math.max(1, s.daysLeftInMonth)) - committed;
  if (perDayMonthly < 100n) return { verdict: 'deny', reasons: ['monthly cap would be exceeded'] };
  if (allowed > perDayMonthly) {
    allowed = perDayMonthly;
    reasons.push(`budget reduced to monthly projection room ${perDayMonthly}`);
  }

  if (r.kind !== 'change_budget' || r.toCents > r.fromCents) {
    const delta = r.kind === 'change_budget' ? allowed - r.fromCents : allowed;
    if (delta > p.ownerApprovalCents)
      return {
        verdict: 'needs_owner',
        reasons: [`commits ${delta} > owner threshold ${p.ownerApprovalCents}`],
      };
  }

  if (allowed !== requested)
    return { verdict: 'allow_with_changes', reasons, dailyBudgetCents: allowed };
  return {
    verdict: 'allow',
    reasons: reasons.length ? reasons : ['within all caps'],
    dailyBudgetCents: allowed,
  };
}

export interface EntityStats {
  id: string;
  level: 'ad' | 'adset' | 'campaign';
  productId: string;
  spendCents: bigint;
  purchases: number;
  status: 'ACTIVE' | 'PAUSED' | string;
}

export interface CutDecision {
  id: string;
  level: EntityStats['level'];
  action: 'pause';
  /** Campaign-level cut that ends the product test as not validated. */
  endsTest: boolean;
  reason: string;
}

/** §11.3 automatic cuts (run by governor-watch). Only ACTIVE entities are considered. */
export function cutDecisions(
  p: GovernorPolicy,
  entities: EntityStats[],
  product: { spendCents: Record<string, bigint>; purchases: Record<string, number> },
): CutDecision[] {
  const out: CutDecision[] = [];
  for (const e of entities) {
    if (e.status !== 'ACTIVE') continue;
    if (
      e.level === 'ad' &&
      e.purchases === 0 &&
      e.spendCents >= mulF(p.breakevenCpaCents, p.killAdSpendMultiple)
    )
      out.push({
        id: e.id,
        level: 'ad',
        action: 'pause',
        endsTest: false,
        reason: `ad spent ${e.spendCents} with 0 purchases`,
      });
    if (
      e.level === 'adset' &&
      e.purchases === 0 &&
      e.spendCents >= mulF(p.breakevenCpaCents, p.killAdsetSpendMultiple)
    )
      out.push({
        id: e.id,
        level: 'adset',
        action: 'pause',
        endsTest: false,
        reason: `adset spent ${e.spendCents} with 0 purchases`,
      });
    if (e.level === 'campaign') {
      const spent = product.spendCents[e.productId] ?? 0n;
      const buys = product.purchases[e.productId] ?? 0;
      if (buys === 0 && spent >= mulF(p.breakevenCpaCents, p.testKillMultiple))
        out.push({
          id: e.id,
          level: 'campaign',
          action: 'pause',
          endsTest: true,
          reason: `product spent ${spent} with no sales (kill multiple)`,
        });
      else if (spent >= testCapCents(p, spent, buys))
        out.push({
          id: e.id,
          level: 'campaign',
          action: 'pause',
          endsTest: true,
          reason: `product test cap exhausted (${spent})`,
        });
    }
  }
  return out;
}

/** §11.5 break-even CPA in ad-account minor units from the main price and real fee rates. */
export function breakevenCpaCents(o: {
  priceArs: number;
  feeRates: number[];
  arsPerAccountUnit: number;
  adTaxRate: number;
}): bigint {
  const net = o.priceArs * (1 - o.feeRates.reduce((a, b) => a + b, 0));
  return BigInt(Math.floor((net / o.arsPerAccountUnit / (1 + o.adTaxRate)) * 100));
}
