import { phoneLengthError } from '@/components/ui/PhoneInput';

it('names the digits a part number needs, and accepts empty or complete ones', () => {
  expect(phoneLengthError('+971501')).toBe('UAE numbers must be exactly 9 digits');
  expect(phoneLengthError('+91987')).toBe('India numbers must be exactly 10 digits');
  for (const ok of ['', null, '+971', '+971501234567', '+919876543210']) expect(phoneLengthError(ok)).toBeNull();
});
