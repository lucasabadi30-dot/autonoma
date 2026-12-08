/**
 * Money is always an integer amount of minor units (centavos) plus a currency.
 * Never use floating point for amounts (PROMPT_MAESTRO §4).
 */
export const CURRENCIES = ['ARS', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export interface Money {
  readonly cents: bigint;
  readonly currency: Currency;
}

export function money(cents: bigint | number, currency: Currency): Money {
  const c = typeof cents === 'number' ? toBigIntStrict(cents) : cents;
  return { cents: c, currency };
}

function toBigIntStrict(n: number): bigint {
  if (!Number.isSafeInteger(n)) throw new RangeError(`cents must be a safe integer, got ${n}`);
  return BigInt(n);
}

/** Parses a decimal string like "19900.00" or "19.900,50" (es-AR) into cents. */
export function parseDecimalToCents(input: string, locale: 'en' | 'es-AR' = 'en'): bigint {
  let s = input.trim();
  if (locale === 'es-AR') s = s.replace(/\./g, '').replace(',', '.');
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new RangeError(`invalid decimal amount: ${input}`);
  const [, sign, whole, frac = ''] = m;
  const cents = BigInt(whole!) * 100n + BigInt(frac.padEnd(2, '0'));
  return sign ? -cents : cents;
}

/** Formats cents as a fixed 2-decimal string ("19900.00"), as payment APIs expect. */
export function centsToDecimalString(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const s = `${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
  return neg ? `-${s}` : s;
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { cents: a.cents + b.cents, currency: a.currency };
}

export function sub(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { cents: a.cents - b.cents, currency: a.currency };
}

/**
 * Multiplies by a rational rate expressed as a decimal string (e.g. "0.0785"),
 * rounding half away from zero to the nearest cent. Avoids float drift.
 */
export function mulRate(a: Money, rate: string): Money {
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(rate.trim());
  if (!m) throw new RangeError(`invalid rate: ${rate}`);
  const [, sign, whole, frac = ''] = m;
  const scale = 10n ** BigInt(frac.length);
  const num = BigInt(whole! + frac) * (sign ? -1n : 1n);
  return { cents: divRoundHalfAway(a.cents * num, scale), currency: a.currency };
}

export function divRoundHalfAway(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError('division by zero');
  const neg = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = (n * 2n + d) / (2n * d);
  return neg ? -q : q;
}

export function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new TypeError(`currency mismatch: ${a.currency} vs ${b.currency}`);
  }
}

export function formatArs(cents: bigint): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${neg ? '-' : ''}$ ${whole}${frac === '00' ? '' : `,${frac}`}`;
}
