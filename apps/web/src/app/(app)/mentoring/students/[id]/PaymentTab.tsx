"use client";

import * as React from 'react';
import { StatusChip, PANEL, MUTED, Section, Banner } from '../../mentoring-ui';
import { dateText, minutesText } from '../../student-hub-view';
import { PaymentData, RATE_WORDS, STATE_WORDS, headline, money, segmentsOf } from '../../payment-view';
import { MentorBilling } from './MentorBilling';

const BAR = { used: 'bg-brand-600', waiting: 'bg-amber-400', left: 'bg-slate-200' } as const;
const ACCENT = { OK: 'border-l-emerald-500', LOW: 'border-l-amber-500', EXHAUSTED: 'border-l-amber-500', OVERDRAWN: 'border-l-red-600', UNKNOWN: 'border-l-slate-300' } as const;
const DOT = { used: 'bg-brand-600', waiting: 'bg-amber-400', left: 'bg-slate-300' } as const;

function Tile({ label, value, hint, tone = 'normal' }: { label: string; value: string; hint?: string; tone?: 'normal' | 'warn' | 'bad' }) {
  return (
    <div className={`${PANEL} h-full px-4 py-3 ${tone === 'bad' ? 'bg-red-50' : tone === 'warn' ? 'bg-amber-50' : ''}`} data-testid="payment-tile">
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <p className={`mt-0.5 text-2xl font-semibold leading-tight ${tone === 'bad' ? 'text-red-800' : tone === 'warn' ? 'text-amber-800' : 'text-slate-900'}`}>{value}</p>
      {hint && <p className={`mt-0.5 text-xs ${MUTED}`}>{hint}</p>}
    </div>
  );
}

/** What the student pays each month per the quotation, offers included. Mentors bill from this from the second payment on. */
function QuotationPriceCard({ q }: { q: NonNullable<PaymentData['quotation']> }) {
  const m = (n: number) => money(n, q.currency);
  const hasOffer = q.offerMonthly !== null;
  return (
    <Section title="Monthly fee per the quotation" aside={`${q.quotationNumber}${q.sentToFinanceAt ? `, sent to Finance ${dateText(q.sentToFinanceAt.slice(0, 10))}` : ', not sent to Finance'}`}>
      <div className={`${PANEL} overflow-hidden`} data-testid="quotation-price">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Subjects, hours and prices in the quotation</caption>
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-600">
              <tr>
                <th scope="col" className="px-4 py-2">Subject</th>
                <th scope="col" className="px-4 py-2 text-right">Hours a month</th>
                <th scope="col" className="px-4 py-2 text-right">Price an hour</th>
                <th scope="col" className="px-4 py-2 text-right">A month</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {q.lines.map((l, i) => (
                <tr key={`${l.subjectName}-${i}`}>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{l.subjectName}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-900">{l.monthlyHours}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {l.offerRate !== null ? (
                      <span><span className="font-semibold text-emerald-700">{m(l.offerRate)}</span> <s className="text-xs text-slate-500">{m(l.normalRate)}</s> <span className="sr-only">offer price, normal price {m(l.normalRate)}</span></span>
                    ) : <span className="text-slate-900">{m(l.normalRate)}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right font-medium tabular-nums text-slate-900">{m(l.offerMonthly ?? l.normalMonthly)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <span className="text-sm font-medium text-slate-700">Monthly fee{hasOffer ? ' with offer' : ''}</span>
          <span className="text-lg font-semibold tabular-nums text-slate-900">
            {m(q.offerMonthly ?? q.normalMonthly)}
            {hasOffer && <s className="ml-2 text-sm font-normal text-slate-500">{m(q.normalMonthly)}</s>}
          </span>
        </div>
      </div>
      <p className={`mt-2 text-xs ${MUTED}`}>Registration fee is not included: Sales collects it once with the first payment.</p>
    </Section>
  );
}

/**
 * The Payment tab: what was paid, how much class time that bought, how much is used, and the class on which it runs out. Read only. The numbers
 * come from the API, which also explains how they are worked out; this page only lays them out.
 */
export function PaymentTab({ data, activationId }: { data: PaymentData; activationId?: string }) {
  const state = STATE_WORDS[data.state];
  const segments = segmentsOf(data);
  const money$ = (n: number) => money(n, data.currency);
  const left = data.remainingMinutes;
  return (
    <div className="space-y-6" data-testid="payment-tab" data-state={data.state}>
      <section aria-label="Paid time" className={`${PANEL} space-y-2 border-l-4 p-5 ${ACCENT[data.state]}`}>        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">When the paid time finishes</h2>
          <StatusChip tone={state.tone}>{state.label}</StatusChip>
        </div>
        <p className="text-lg font-medium leading-snug text-slate-900" data-testid="payment-headline">{headline(data)}</p>
        {data.state === 'UNKNOWN' && data.paid > 0 && <p className={`text-sm ${MUTED}`}>Generate the student&apos;s quotation to record the price per hour. The hours follow from it.</p>}
      </section>

      <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-4" aria-label="Payment figures">
        <li><Tile label="Paid" value={money$(data.paid)} hint={data.billed > 0 ? `of ${money$(data.billed)} billed${data.outstanding > 0 ? `, ${money$(data.outstanding)} still to pay` : ', fully paid'}` : 'Nothing billed yet'} tone={data.overdueAmount > 0 ? 'warn' : 'normal'} /></li>
        <li><Tile label="Class time paid for" value={data.paidMinutes === null ? 'n/a' : minutesText(data.paidMinutes)} hint={data.hourlyRate ? `${money$(data.tuitionPaid)} at ${money$(data.hourlyRate)} an hour (${RATE_WORDS[data.rateSource ?? 'NORMAL']})${data.registrationFee > 0 ? `, after ${money$(data.registrationFee)} registration fee` : ''}` : 'No price per hour on record'} /></li>
        <li><Tile label="Class time used" value={minutesText(data.consumedMinutes)} hint={data.waitingMinutes > 0 ? `${minutesText(data.waitingMinutes)} more waiting for verification` : 'Verified classes only'} /></li>
        <li><Tile label="Class time left" value={left === null ? 'n/a' : left < 0 ? `${minutesText(-left)} over` : minutesText(left)} hint={left === null ? undefined : left < 0 ? 'Taken beyond what was paid for' : data.waitingMinutes > 0 ? `${minutesText(Math.min(data.waitingMinutes, left))} of it is already taken by classes waiting for verification` : 'Paid for and not yet used'} tone={left !== null && left < 0 ? 'bad' : left === 0 ? 'warn' : 'normal'} /></li>
      </ul>

      {segments.length > 0 && (
        <section aria-label="How the paid time is used" className={`${PANEL} space-y-3 p-4`} data-testid="payment-bar">
          <h2 className="text-base font-semibold text-slate-900">Paid time used so far</h2>
          <div className="flex h-4 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label={segments.map((s) => `${s.label} ${minutesText(s.minutes)}`).join(', ')}>
            {segments.map((s) => <span key={s.key} className={`h-full ${BAR[s.key]}`} style={{ width: `${s.percent}%` }} />)}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-800">
            {segments.map((s) => (
              <li key={s.key} className="inline-flex items-center gap-2"><span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${DOT[s.key]}`} />{s.label}: <span className="font-medium">{minutesText(s.minutes)}</span></li>
            ))}
          </ul>
        </section>
      )}

      {data.quotation && <QuotationPriceCard q={data.quotation} />}

      {data.studentId && activationId && <MentorBilling studentId={data.studentId} activationId={activationId} />}

      {(data.nextInstallment || data.overdueAmount > 0) && (
        <Section title="Still to pay">
          {data.overdueAmount > 0 && <Banner tone="warning">{money$(data.overdueAmount)} is overdue.</Banner>}
          {data.nextInstallment && (
            <p className={`${PANEL} px-4 py-3 text-sm text-slate-900`} data-testid="next-installment">
              Next payment: <span className="font-semibold">{money$(data.nextInstallment.amount)}</span> due {dateText(data.nextInstallment.dueDate)}{data.nextInstallment.overdue ? ', overdue' : ''}.
            </p>
          )}
        </Section>
      )}

      <Section title="Payments received" aside={data.refunded > 0 ? `${money$(data.refunded)} refunded` : undefined}>
        {data.payments.length === 0 ? <p className={`${PANEL} px-4 py-3 text-sm ${MUTED}`}>No payment has been recorded.</p> : (
          <ul className={`${PANEL} divide-y divide-slate-100`} aria-label="Payments">
            {data.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm" data-testid="payment-row">
                <span className="text-slate-900">{dateText(p.receivedAt)} <span className={MUTED}>{p.businessId}</span></span>
                <span className="flex items-center gap-2">
                  {p.status === 'REVERSED' && <StatusChip tone="neutral">Reversed, not counted</StatusChip>}
                  <span className={`font-medium ${p.status === 'REVERSED' ? 'text-slate-600 line-through' : 'text-slate-900'}`}>{money$(p.amount)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <details className={`${PANEL} p-4 text-sm text-slate-800`} data-testid="payment-how">
        <summary className="cursor-pointer font-medium text-brand-700">How this is worked out</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Paid is every payment received on the student&apos;s issued invoices, less refunds that were carried out. A reversed payment counts for nothing.</li>
          <li>The registration fee is paid first, so it is taken off before the money is turned into class time.</li>
          <li>Class time paid for is the tuition paid divided by the price per hour in the student&apos;s quotation.</li>
          <li>Class time used counts only classes the Mentor has verified. A class that was held but not verified yet is shown as waiting.</li>
          <li>The paid time finishes on the class that uses the last of it, counting the waiting classes first and then the classes in the timetable. Past the last scheduled class the date is an estimate from the weekly pace.</li>
          <li>As of {dateText(data.asOf)}, looking ahead to {dateText(data.horizonEnd)}. Nothing here changes a payment.</li>
        </ul>
      </details>
    </div>
  );
}
