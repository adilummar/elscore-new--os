import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { QuotationReasons } from '@/components/quotations/QuotationReasons';
import { familyOffers, startingOffers, type KnownRates } from '@/lib/leads/agreed-rates';
import { EarlierRates } from './[id]/components/GenerateQuotationDialog';

const past = { rate: 12, normalRate: 14, offered: true, duration: 'EVERY_MONTH' as const, reason: 'Siblings', quotationNumber: 'QUO-1', date: '2026-12-01T08:00:00Z' };
const sara = { ...past, studentId: 's2', studentName: 'Sara', subjectId: 'e', subjectName: 'English', gradeName: 'Grade 7' };
const rates: KnownRates = { subjects: { m: { agreed: past, last: { ...past, rate: 10, duration: 'ONCE', quotationNumber: 'QUO-2' } }, p: { agreed: null, last: { ...past, duration: null } } }, family: [sara] };
const html = (subjectId: string, rate = 14) => renderToStaticMarkup(React.createElement(EarlierRates, { rates, subjectId, currency: 'AED', normalRate: 14, rate, onUse: () => undefined }));
const text = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('earlier rates in the quotation builder', () => {
  it('starts a quotation with the agreed rates only', () => {
    expect(startingOffers(rates, ['m', 'p', 'x'])).toEqual({ m: '12' });
  });

  it('shows the agreed rate, the last rate and the family, each with a button', () => {
    const out = html('m');
    expect(text(out)).toContain('Agreed rate AED 12 , QUO-1, 1 Dec 2026. Siblings');
    expect(text(out)).toContain('Last rate AED 10 (one-time offer), QUO-2');
    expect(text(out)).toContain('Sara pays AED 12 for English, Grade 7');
    expect(out.match(/Use this rate/g)).toHaveLength(3);
    expect(html('m', 12).match(/Use this rate/g)).toHaveLength(1);
  });

  it('prefers the same subject of a brother or sister', () => {
    const maths = { ...sara, subjectId: 'm', subjectName: 'Maths' };
    expect(familyOffers({ subjects: {}, family: [sara, maths] }, 'm')).toEqual([maths]);
  });

  it('shows staff the reason and the note, and nothing when there is neither', () => {
    const show = (quotation: object) => text(renderToStaticMarkup(React.createElement(QuotationReasons, { quotation })));
    expect(show({ offerReason: 'More than 40 classes', quotationNotes: 'Thank you' })).toMatch(/Reason for the offer: More than 40 classes.*Note to the family: Thank you/);
    expect(show({})).toBe('');
  });
});
