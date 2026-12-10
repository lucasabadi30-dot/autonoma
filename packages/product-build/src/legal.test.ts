import { describe, expect, it } from 'vitest';
import { legalDocs } from './legal.js';

describe('legalDocs', () => {
  const base = {
    storeName: 'Dumo',
    contactEmail: 'hola@example.com',
    address: 'Calle 1, CABA',
    regretWindowDays: 10,
    regretUrl: 'https://ops.example.com/arrepentimiento',
  };

  it('links the regret form from the refund policy and states the window', () => {
    const d = legalDocs(base);
    expect(d.policies.REFUND_POLICY).toContain('https://ops.example.com/arrepentimiento');
    expect(d.policies.REFUND_POLICY).toContain('10 días corridos');
    expect(d.policies.PRIVACY_POLICY).toContain('25.326');
    expect(d.regretPage.body).toContain('sin registrarte');
  });

  it('shows legal name and CUIT only when given, escaped', () => {
    expect(legalDocs(base).policies.CONTACT_INFORMATION).not.toContain('CUIT');
    const d = legalDocs({ ...base, legalName: 'A <b>', cuit: '20-1-3' });
    expect(d.policies.CONTACT_INFORMATION).toContain('CUIT: 20-1-3');
    expect(d.policies.CONTACT_INFORMATION).not.toContain('<b>');
  });
});
