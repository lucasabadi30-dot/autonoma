import { describe, expect, it } from 'vitest';
import { checkAccess, escapeHtml, renderOpportunitiesPage } from './opportunities';

const basic = (user: string, pw: string) =>
  `Basic ${Buffer.from(`${user}:${pw}`).toString('base64')}`;

describe('opportunities view', () => {
  it('fails closed without a password and checks basic auth', () => {
    expect(checkAccess(basic('a', 'x'), undefined)).toBe('not_configured');
    expect(checkAccess(basic('a', 'short'), 'short')).toBe('not_configured');
    const pw = 'a-long-generated-password';
    expect(checkAccess(null, pw)).toBe('unauthorized');
    expect(checkAccess(basic('dueño', 'wrong-password-here'), pw)).toBe('unauthorized');
    expect(checkAccess(basic('dueño', pw), pw)).toBe('ok');
    expect(checkAccess(basic('', `${pw}`), pw)).toBe('ok');
  });

  it('escapes every value (titles come from agents and web pages)', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;',
    );
    const page = renderOpportunitiesPage(
      [],
      [
        {
          key: 'planner-ar',
          title: '<img src=x onerror=alert(1)>',
          niche: 'Planners',
          total_score: '76.00',
          status: 'scored',
          risk_flags: [],
          scores: { ar_demand: { value: 8, effective: 8, weight: 20 } },
          sources: 6,
          updated_at: new Date('2026-12-10T12:00:00Z'),
        },
      ],
      [{ status: 'verified', n: 10 }],
      65,
    );
    expect(page).not.toContain('<img');
    expect(page).toContain('76.0</strong> ✅');
    expect(page).toContain('verified: 10');
    expect(page).toContain('noindex');
  });
});
