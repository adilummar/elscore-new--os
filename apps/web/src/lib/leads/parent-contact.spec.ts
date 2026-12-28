import { cleanPhone, emailError } from './parent-contact';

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
