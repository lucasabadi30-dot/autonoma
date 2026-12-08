/**
 * Rounds half up after trimming binary floating-point noise (e.g. 1.255 * 100 = 125.49999999999999),
 * so decimal amounts written in YAML round the way a person reading them expects.
 */
function roundHalfUp(value: number): number {
  return Math.round(Number(value.toFixed(6)));
}

/** USD amount (from agents.yaml) → Managed Agents budget amount: whole US cents as a string (ADR-0002 D10). */
export function usdToBudgetCents(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) throw new Error('budget must be a positive USD amount');
  const cents = roundHalfUp(usd * 100);
  if (cents < 1) throw new Error('budget must be at least 1 cent');
  return String(cents);
}

/** Managed Agents `list_cost.amount` (whole cents string) → USD micros. */
export function listCostCentsToMicros(amount: string | null | undefined): bigint {
  if (amount === null || amount === undefined || amount === '') return 0n;
  if (!/^\d+$/.test(amount)) throw new Error(`unexpected list_cost amount ${amount}`);
  return BigInt(amount) * 10_000n;
}

/** Agent SDK `total_cost_usd` (float) → USD micros, rounded half up. */
export function usdFloatToMicros(usd: number): bigint {
  if (!Number.isFinite(usd) || usd < 0) return 0n;
  return BigInt(roundHalfUp(usd * 1_000_000));
}
