import { describe, expect, it } from 'vitest';
import { newId, newPublicCode, newSecretToken, sha256Hex } from './ids.js';
import { maskEmail } from './logger.js';
import { buenosAiresDate } from './dates.js';

describe('ids', () => {
  it('generates time-ordered uuid v7', () => {
    const a = newId();
    const b = newId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
  it('generates 32-byte base64url tokens and hashes them', () => {
    const t = newSecretToken();
    expect(Buffer.from(t, 'base64url')).toHaveLength(32);
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
  it('generates readable public codes', () => {
    expect(newPublicCode()).toMatch(/^AUT-[A-HJ-NP-Z2-9]{6}$/);
  });
  it('masks emails', () => {
    expect(maskEmail('juan.perez@gmail.com')).toBe('j***z@gmail.com');
    expect(maskEmail('ab@x.com')).toBe('**@x.com');
  });
  it('computes Buenos Aires calendar date', () => {
    expect(buenosAiresDate(new Date('2026-12-09T02:30:00Z'))).toBe('2026-12-08');
  });
});
