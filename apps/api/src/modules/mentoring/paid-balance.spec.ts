import { BalanceFacts, balanceAlerts, paidBalance } from './paid-balance';

const TODAY = '2026-12-07';
const dates = (n: number, from: string) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
const held = (n: number, minutes = 60) => dates(n, '2026-11-01').map((date) => ({ date, minutes }));
const ahead = (n: number, from = '2026-12-08', minutes = 60) => dates(n, from).map((date) => ({ date, minutes, kind: 'SCHEDULED' as const }));
const waiting = (n: number, minutes = 60) => dates(n, '2026-12-01').map((date) => ({ date, minutes, kind: 'WAITING' as const }));
/** A parent who paid for 12 classes of one hour. */
const facts = (over: Partial<BalanceFacts> = {}): BalanceFacts => ({ today: TODAY, tuitionPaid: 1200, paidMinutes: 720, verified: [], expected: ahead(2), ...over });

describe('a student enrolled before any payment', () => {
  const at = (minutes: number) => paidBalance(facts({ tuitionPaid: 0, paidMinutes: null, unpaidStartMinutes: minutes }));

  it.each([[0, 'PENDING'], [90, 'PENDING'], [179, 'PENDING'], [180, 'STOPPED'], [210, 'STOPPED']] as const)('after %i minutes of classes is %s', (minutes, state) => {
    expect(at(minutes)).toMatchObject({ state, unknownReason: null, unpaidStart: { usedMinutes: minutes, limitMinutes: 180 } });
  });

  it('tells the Mentor once at the start and once when classes pause, with the reason', () => {
    const say = (minutes: number) => balanceAlerts(at(minutes), 'Asha', null, TODAY, false);
    expect(say(0)).toEqual(say(90));
    expect(say(0)[0]).toMatchObject({ key: 'unpaid-start:open', message: expect.stringContaining('3 h of classes are allowed') });
    expect(say(180)).toHaveLength(1);
    expect(say(180)[0]).toMatchObject({ key: 'unpaid-start:stopped', message: expect.stringContaining('paused: payment pending') });
  });

  it('has nothing to do with anyone else', () => {
    expect(paidBalance(facts({ tuitionPaid: 0 }))).toMatchObject({ state: 'UNKNOWN', unpaidStart: null });
    expect(paidBalance(facts())).toMatchObject({ state: 'OK', unpaidStart: null });
  });
});

describe('a parent who paid for 12 classes', () => {
  const at = (n: number) => paidBalance(facts({ verified: held(n) }));

  it.each([
    [0, 'OK', 0, 12, 0], [8, 'OK', 8, 4, 0],
    [9, 'LOW', 9, 3, 0], [11, 'LOW', 11, 1, 0],
    [12, 'PENDING', 12, 0, 0],
    [13, 'PENDING', 12, 0, 1], [14, 'PENDING', 12, 0, 2],
    [15, 'STOPPED', 12, 0, 3], [16, 'STOPPED', 12, 0, 4],
  ] as const)('after %i classes is %s', (n, state, used, left, extra) => {
    expect(at(n)).toMatchObject({ state, paidClasses: 12, usedClasses: used, leftClasses: left, extraClasses: extra, extraAllowed: 3 });
  });

  it('takes the extra classes already held off the next payment first', () => {
    // 3 extra classes were held, then the parent paid for 12 more: 9 are left, not 12.
    expect(paidBalance(facts({ paidMinutes: 1440, verified: held(15) }))).toMatchObject({ state: 'OK', paidClasses: 24, usedClasses: 15, leftClasses: 9, extraClasses: 0 });
    // A payment that covers only one of the extra classes leaves two extra, so classes may go on again.
    expect(paidBalance(facts({ paidMinutes: 780, verified: held(15) }))).toMatchObject({ state: 'PENDING', usedClasses: 13, extraClasses: 2 });
  });
});

describe('what counts as a class', () => {
  it('does not turn a rounding minute into a class or an extra class', () => {
    expect(paidBalance(facts({ paidMinutes: 719, verified: held(12) }))).toMatchObject({ usedClasses: 12, extraClasses: 0, leftClasses: 0 });
    expect(paidBalance(facts({ paidMinutes: 721, verified: held(13) }))).toMatchObject({ usedClasses: 12, extraClasses: 1 });
  });

  it('measures what is left in the usual class length', () => {
    expect(paidBalance(facts({ expected: ahead(4, '2026-12-08', 90) })).leftClasses).toBe(8);
    expect(paidBalance(facts({ expected: [], verified: held(2, 120) })).leftClasses).toBe(4);
  });

  it('leaves held classes the Mentor has not verified out of the used count, but warns for them', () => {
    const b = paidBalance(facts({ verified: held(7), expected: [...waiting(2), ...ahead(2)] }));
    expect(b).toMatchObject({ usedClasses: 7, leftClasses: 5, waitingClasses: 2, state: 'LOW', fewLeft: true });
  });

  it('never stops on classes that were not verified', () => {
    expect(paidBalance(facts({ verified: held(12), expected: waiting(6) })).state).toBe('PENDING');
  });

  it('ignores a verified class with no minutes', () => {
    expect(paidBalance(facts({ verified: [...held(3), { date: '2026-11-20', minutes: 0 }] })).usedClasses).toBe(3);
  });
});

describe('the check from the 16th', () => {
  const eight = (today: string, classes: number) => paidBalance(facts({ today, verified: held(7), expected: ahead(classes, today) }));
  it('warns when what is left will not cover the rest of the month', () => {
    expect(eight('2026-12-16', 6)).toMatchObject({ state: 'LOW', fewLeft: false, monthShort: true, leftClasses: 5 });
  });
  it('is quiet when it does cover it, and before the 16th', () => {
    expect(eight('2026-12-16', 5)).toMatchObject({ state: 'OK', monthShort: false });
    expect(eight('2026-12-15', 14)).toMatchObject({ state: 'OK', monthShort: false });
  });
  it('looks at this month only', () => {
    expect(eight('2026-12-28', 20)).toMatchObject({ state: 'OK' }); // four classes before the month ends
  });
});

describe('when there is no balance', () => {
  it('says why, and never stops anyone', () => {
    expect(paidBalance(facts({ tuitionPaid: 0, paidMinutes: 0, verified: held(20) }))).toMatchObject({ state: 'UNKNOWN', unknownReason: 'NO_PAYMENT' });
    expect(paidBalance(facts({ paidMinutes: null, verified: held(20) }))).toMatchObject({ state: 'UNKNOWN', unknownReason: 'NO_PRICE' });
  });
});

describe('the messages to the Mentor', () => {
  const of = (over: Partial<BalanceFacts>) => { const f = facts(over); return balanceAlerts(paidBalance(f), 'Asha Menon', f.paidMinutes, f.today, true); };
  it('sends nothing while the balance is fine or unknown', () => {
    expect(of({})).toEqual([]);
    expect(of({ tuitionPaid: 0 })).toEqual([]);
  });
  it('says how many are left, and repeats only after another payment', () => {
    const nine = of({ verified: held(9) });
    expect(nine).toEqual([{ type: 'MENTORING_PAYMENT_LOW', key: 'low:720', message: 'Payment low for Asha Menon. 3 classes left of 12 paid. Ask the parent for the next payment.' }]);
    expect(of({ verified: held(10) })[0].key).toBe(nine[0].key);
    expect(of({ verified: held(22), paidMinutes: 1440 })[0].key).not.toBe(nine[0].key);
  });
  it('sends the mid-month message once a month, beside the other one', () => {
    expect(of({ today: '2026-12-16', verified: held(10), expected: ahead(6, '2026-12-16') }).map((a) => a.key)).toEqual(['low:720', 'month:2026-12']);
  });
  it('does not promise a stop while the stop is switched off', () => {
    const f = facts({ verified: held(12) });
    expect(balanceAlerts(paidBalance(f), 'Asha Menon', f.paidMinutes, f.today, false)[0].message).toBe('Payment pending for Asha Menon. All 12 paid classes are used. 3 extra classes are allowed. Ask the parent to pay now.');
  });
  it('says pending, then that the extra classes are used', () => {
    expect(of({ verified: held(13) })[0]).toMatchObject({ type: 'MENTORING_PAYMENT_PENDING', key: 'pending:720' });
    expect(of({ verified: held(15) })[0]).toMatchObject({ type: 'MENTORING_PAYMENT_PENDING', key: 'stopped:720' });
  });
});
