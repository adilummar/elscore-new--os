import { canChangeLeadSource, cleanPhone, emailError } from './parent-contact';

describe('parent contact on a lead', () => {
  it('treats a country code alone as no number', () => {
    expect(cleanPhone('+971')).toBe('');
    expect(cleanPhone(null)).toBe('');
    expect(cleanPhone('+971501234567')).toBe('+971501234567');
  });

  it('accepts an empty or real email and refuses the rest', () => {
    for (const ok of ['', '  ', 'parent@gmail.com', ' a.b@school.ae ']) expect(emailError(ok)).toBeNull();
    for (const bad of ['parent', 'parent@', 'parent@gmail', 'a b@gmail.com']) expect(emailError(bad)).not.toBeNull();
  });
});

describe('canChangeLeadSource', () => {
  const perms = (...codes: string[]) => (code: string) => codes.includes(code);

  it('is the lead\'s owner or someone who reads every lead', () => {
    expect(canChangeLeadSource(perms('lead.update'), 'sales-1', 'sales-1')).toBe(true);
    expect(canChangeLeadSource(perms('lead.update', 'lead.read-all'), 'sales-1', 'head-1')).toBe(true);
  });

  it('is not the Demo team, also on a lead without an owner', () => {
    expect(canChangeLeadSource(perms('lead.update', 'lead.work.demo'), 'sales-1', 'demo-1')).toBe(false);
    expect(canChangeLeadSource(perms('lead.update', 'lead.work.demo'), null, undefined)).toBe(false);
  });
});
