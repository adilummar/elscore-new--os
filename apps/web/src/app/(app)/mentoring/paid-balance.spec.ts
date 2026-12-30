import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { agreedLabel, periodOf, toAgreed, toMonthly } from '@/lib/agreed-hours';
import { PaidBalanceCard, PaidBalanceStrip } from './PaidBalanceCard';
import { BalanceRow, PaidBalance, balanceAdvice, balanceHeadline, balanceMarks, balanceStatus, waitingText } from './paid-balance-view';
import { BalanceTable, StopSwitch } from './payments/PaymentsClient';

const b = (over: Partial<PaidBalance> = {}): PaidBalance => ({ state: 'OK', unknownReason: null, paidClasses: 12, usedClasses: 8, leftClasses: 4, waitingClasses: 0, extraClasses: 0, extraAllowed: 3, fewLeft: false, monthShort: false, stoppedSince: null, stopEnabled: true, ...over });
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ').trim();
const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe('hours as agreed with the parent', () => {
  it('turns 4 a week into 16 a month and back', () => {
    expect([toMonthly(4, 'WEEKLY'), toMonthly(8, 'BIWEEKLY'), toMonthly(4, 'MONTHLY')]).toEqual([16, 16, 4]);
    expect([toAgreed('16', 'WEEKLY'), toAgreed('16', 'BIWEEKLY'), toAgreed(null, 'WEEKLY')]).toEqual([4, 8, null]);
  });
  it('labels them the way they were agreed, and older hours as per month', () => {
    expect(agreedLabel('16', 'WEEKLY')).toBe('4 h a week');
    expect(agreedLabel(16, 'BIWEEKLY')).toBe('8 h every 2 weeks');
    expect(agreedLabel('12', undefined)).toBe('12 h a month');
    expect(agreedLabel(null, 'WEEKLY')).toBeNull();
    expect(periodOf('nonsense')).toBe('MONTHLY');
  });
});

describe('the paid class balance in words', () => {
  it.each([
    [b(), 'Paid', '8 of 12 paid classes used, 4 left', null],
    [b({ state: 'LOW', usedClasses: 9, leftClasses: 3, fewLeft: true }), 'Payment low', '9 of 12 paid classes used, 3 left', 'Ask the parent for the next payment.'],
    [b({ state: 'LOW', monthShort: true }), 'Payment low', '8 of 12 paid classes used, 4 left', 'Not enough for this month. Ask the parent for the next payment.'],
    [b({ state: 'PENDING', usedClasses: 12, leftClasses: 0 }), 'Payment pending', 'All 12 paid classes used', '3 extra classes are allowed, then classes stop until the parent pays.'],
    [b({ state: 'PENDING', usedClasses: 12, leftClasses: 0, extraClasses: 1 }), 'Payment pending', 'All 12 paid classes used, and 1 more class without payment', 'Extra class 1 of 3 is used. Classes stop after 3, until the parent pays.'],
    [b({ state: 'STOPPED', usedClasses: 12, leftClasses: 0, extraClasses: 3 }), 'Payment pending', 'All 12 paid classes used, and 3 more classes without payment', 'The 3 extra classes are used up. Ask the parent to pay before the next class.'],
  ])('%#', (balance, label, headline, advice) => {
    expect([balanceStatus(balance).label, balanceHeadline(balance), balanceAdvice(balance)]).toEqual([label, headline, advice]);
  });
  it('gives the reason when a student was enrolled before payment, whatever the switch says', () => {
    const start = b({ state: 'PENDING', paidClasses: 0, usedClasses: 0, leftClasses: 0, stopEnabled: false, unpaidStart: { usedMinutes: 90, limitMinutes: 180 } });
    expect([balanceStatus(start).label, balanceHeadline(start), balanceAdvice(start)]).toEqual(['Payment pending', 'Enrolled before payment', '1 h 30 min of 3 h used, then classes pause.']);
    const paused = { ...start, state: 'STOPPED' as const, stoppedSince: '2026-12-30T10:00:00Z', unpaidStart: { usedMinutes: 180, limitMinutes: 180 } };
    expect([balanceStatus(paused).label, balanceHeadline(paused)]).toEqual(['Classes paused', 'Payment pending']);
    expect(balanceAdvice(paused)).toMatch(/verifying a payment/);
  });
  it('does not promise a stop while the stop is switched off', () => {
    for (const extraClasses of [0, 1]) expect(balanceAdvice(b({ state: 'PENDING', usedClasses: 12, leftClasses: 0, extraClasses, stopEnabled: false }))).not.toMatch(/stop/);
  });
  it('says classes are stopped only when they are', () => {
    const stopped = b({ state: 'STOPPED', usedClasses: 12, leftClasses: 0, extraClasses: 3, stoppedSince: '2026-12-07T12:30:00.000Z' });
    expect(balanceStatus(stopped).label).toBe('Classes stopped');
    expect(balanceAdvice(stopped)).toContain('stopped since 7 Dec 2026');
  });
  it('says why there is no balance', () => {
    expect(balanceHeadline(b({ state: 'UNKNOWN', unknownReason: 'NO_PAYMENT' }))).toContain('No class payment');
    expect(balanceHeadline(b({ state: 'UNKNOWN', unknownReason: 'NO_PRICE' }))).toContain('No quotation');
  });
  it('mentions held classes that still need verifying', () => {
    expect(waitingText(b({ waitingClasses: 1 }))).toBe('1 more held class is waiting to be verified');
    expect(waitingText(b())).toBeNull();
  });
});

describe('the balance on the profile', () => {
  it('draws one mark for each class, and a bar when there are too many to count', () => {
    expect(balanceMarks(b())).toHaveLength(12);
    const card = text(html(React.createElement(PaidBalanceCard, { balance: b({ state: 'PENDING', usedClasses: 12, leftClasses: 0, extraClasses: 2 }) })));
    expect(card).toContain('Used: 12');
    expect(card).toContain('Held without payment: 2');
    expect(html(React.createElement(PaidBalanceCard, { balance: b({ paidClasses: 60, usedClasses: 30, leftClasses: 30 }) }))).toContain('width:50%');
  });
  it('shows the same line under the name', () => {
    expect(text(html(React.createElement(PaidBalanceStrip, { balance: b({ state: 'LOW', usedClasses: 9, leftClasses: 3 }), onOpen: () => undefined })))).toBe('Payment low 9 of 12 paid classes used, 3 left Ask the parent for the next payment.');
  });
});

describe('the Payments page', () => {
  const row = (over: Partial<BalanceRow> = {}): BalanceRow => ({ ...b({ state: 'LOW' }), activationId: 'act-1', studentName: 'Asha Menon', studentCode: 'STU-1', mentorName: 'Mira', ...over });
  const list = (over = {}) => ({ rows: [row()], stopEnabled: false, canConfigure: true, checked: 5, ...over });
  const sw = (data: ReturnType<typeof list>) => text(html(React.createElement(StopSwitch, { data, onChange: async () => undefined })));
  it('lists the students with a link to their Payment tab', () => {
    const out = html(React.createElement(BalanceTable, { data: list() }));
    expect(out).toContain('href="/mentoring/students/act-1?tab=payment"');
    expect(text(out)).not.toContain('Mentor'); // one Mentor, so the column adds nothing
    expect(text(html(React.createElement(BalanceTable, { data: list({ rows: [row(), row({ activationId: 'act-2', mentorName: 'Nia' })] }) })))).toContain('Nia');
  });
  it('says so when nobody needs a call', () => {
    expect(text(html(React.createElement(BalanceTable, { data: list({ rows: [] }) })))).toBe('All 5 active students have enough paid classes.');
  });
  it('offers the switch only to someone who may use it', () => {
    expect(sw(list())).toContain('Switch on');
    expect(sw(list({ canConfigure: false }))).not.toContain('Switch on');
    expect(sw(list({ stopEnabled: true }))).toContain('Switch off');
  });
});
