import { describe, expect, it } from 'vitest';
import {
  add,
  centsToDecimalString,
  divRoundHalfAway,
  formatArs,
  money,
  mulRate,
  parseDecimalToCents,
  sub,
} from './money.js';

describe('money', () => {
  it('parses decimals into cents without float drift', () => {
    expect(parseDecimalToCents('19900')).toBe(1990000n);
    expect(parseDecimalToCents('19900.5')).toBe(1990050n);
    expect(parseDecimalToCents('0.1')).toBe(10n);
    expect(parseDecimalToCents('19.900,50', 'es-AR')).toBe(1990050n);
    expect(() => parseDecimalToCents('1.234')).toThrow();
  });

  it('formats cents for payment APIs', () => {
    expect(centsToDecimalString(1990000n)).toBe('19900.00');
    expect(centsToDecimalString(5n)).toBe('0.05');
    expect(centsToDecimalString(-150n)).toBe('-1.50');
  });

  it('adds and subtracts only same currency', () => {
    const main = money(1990000n, 'ARS');
    const bump = money(500000n, 'ARS');
    expect(add(main, bump).cents).toBe(2490000n); // ARS 24.900 (§23 Etapa 7)
    expect(sub(main, bump).cents).toBe(1490000n);
    expect(() => add(main, money(100, 'USD'))).toThrow(/currency mismatch/);
  });

  it('applies rates with half-away-from-zero rounding', () => {
    // MP fee example 7.85% of ARS 19.900 = 1562.15
    expect(mulRate(money(1990000n, 'ARS'), '0.0785').cents).toBe(156215n);
    expect(mulRate(money(1n, 'ARS'), '0.5').cents).toBe(1n);
    expect(mulRate(money(-1n, 'ARS'), '0.5').cents).toBe(-1n);
    expect(divRoundHalfAway(5n, 2n)).toBe(3n);
    expect(divRoundHalfAway(-5n, 2n)).toBe(-3n);
  });

  it('rejects unsafe numeric cents', () => {
    expect(() => money(0.5, 'ARS')).toThrow();
  });

  it('formats ARS for humans', () => {
    expect(formatArs(1990000n)).toBe('$ 19.900');
    expect(formatArs(2490050n)).toBe('$ 24.900,50');
  });
});
