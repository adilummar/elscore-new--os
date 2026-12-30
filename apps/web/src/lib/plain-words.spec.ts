import { plainMessage, plainWords } from './plain-words';

describe('plainWords', () => {
  it('writes a code as words', () => {
    expect(plainWords('NO_SHOW')).toBe('No show');
    expect(plainWords('INACTIVE_FROM_NOW')).toBe('Inactive from now');
    expect(plainWords('ACTIVE')).toBe('Active');
    expect(plainWords('meta_ads')).toBe('Meta ads');
  });
  it('keeps short forms and names', () => {
    expect(plainWords('HR_FORMALITIES')).toBe('HR formalities');
    expect(plainWords('WHATSAPP_CHAT')).toBe('WhatsApp chat');
    expect(plainWords('UPI')).toBe('UPI');
  });
  it('leaves ordinary text, blanks and numbers alone', () => {
    expect(plainWords('Google Ads')).toBe('Google Ads');
    expect(plainWords('2 per week')).toBe('2 per week');
    expect(plainWords('')).toBe('');
    expect(plainWords(null)).toBeNull();
    expect(plainWords(undefined)).toBeUndefined();
    expect(plainWords(4)).toBe(4);
  });
});

describe('plainMessage', () => {
  it('writes the codes inside a sentence as words', () => {
    expect(plainMessage('Only vacancies in PENDING_APPROVAL status can be reviewed')).toBe('Only vacancies in pending approval status can be reviewed');
    expect(plainMessage("Cannot upload documents for case in 'ON_HOLD' status.")).toBe('Cannot upload documents for case in "On hold" status.');
  });
  it('leaves a bare code and an ordinary message alone', () => {
    expect(plainMessage('UNAUTHORIZED')).toBe('UNAUTHORIZED');
    expect(plainMessage('Bill INV-0042 is already paid')).toBe('Bill INV-0042 is already paid');
  });
});
