"use client";

import * as React from 'react';
import { Button } from '@/components/ui/Button';
import { usePermissions } from '@/components/providers/AuthProvider';
import { fmtIstDate } from '@/lib/time';
import { QuotationReasons } from '@/components/quotations/QuotationReasons';
import { QuotationStateChip } from '@/components/quotations/QuotationStateChip';
import { needsHead, amountDueLabel, canGenerateQuotation, canSendToFinance, quotationState, senderName } from '@/lib/leads/quotation-rules';
import Link from 'next/link';
import { Download, FileText, Send } from 'lucide-react';
import { getStudentQuotationsAction } from '../../actions';
import { GenerateQuotationDialog } from './GenerateQuotationDialog';
import { AddEditRequirementDialog } from './AddEditRequirementDialog';
import { HeadCheckActions } from './HeadCheckActions';
import { PendingPaymentBar } from './PendingPaymentBar';
import { SendToFinanceDialog, WithdrawQuotationDialog } from './SendToFinanceDialog';
import { pendingPayment } from '@/lib/leads/pending-payment';
import { plainError } from '@/lib/errors/plain-error';

const money = (currency: string, value: unknown) =>
  `${currency} ${Number(value ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

const studentNameOf = (s: any) => `${s?.firstName ?? ''} ${s?.lastName ?? ''}`.trim();

/**
 * Quotations on the lead's Finance tab (moved from the Students tab, owner decision 2026-12-14).
 * Sales generates quotations here and sends the agreed ones to Finance. Everyone else sees only the
 * quotations sent to Finance; the API enforces that, this page only lays it out.
 */
export function LeadQuotations({ lead, onUpdate }: { lead: any; onUpdate: () => void }) {
  const { hasPermission } = usePermissions();
  const canCreate = hasPermission('quotation.create');
  const students: any[] = lead?.students ?? [];

  const [builderFor, setBuilderFor] = React.useState<any>(null);
  const [requirement, setRequirement] = React.useState<{ studentId: string; req: any } | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);

  if (!hasPermission('quotation.read')) return null;

  return (
    <section aria-labelledby="quotations-heading" className="space-y-4">
      <div>
        <h2 id="quotations-heading" className="text-base font-semibold text-slate-900">Quotations</h2>
      </div>

      {students.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-600">
          No students on this lead yet. Add one on the Students tab first.
        </p>
      ) : (
        students.map((student) => (
          <div key={student.id} className="rounded-lg border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="truncate font-semibold text-slate-900">{studentNameOf(student) || 'Unnamed student'}</h3>
                <p className="text-xs text-slate-500">
                  {[student.businessId, `${student.requirements?.length ?? 0} subject${student.requirements?.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
                </p>
              </div>
              {canCreate && (
                canGenerateQuotation(lead?.status, student) ? (
                  <Button size="sm" className="gap-1.5 self-start sm:self-auto" onClick={() => setBuilderFor({ student })}>
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    Generate Quotation
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 self-start rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 sm:self-auto">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    Quotation opens after a completed demo
                  </span>
                )
              )}
            </div>
            <StudentQuotationList
              student={student}
              leadId={lead.id}
              canCreate={canCreate}
              refreshKey={refreshKey}
              onEdit={(quotation) => setBuilderFor({ student, quotation })}
            />
          </div>
        ))
      )}

      {builderFor && (
        <GenerateQuotationDialog
          student={builderFor.student}
          quotation={builderFor.quotation}
          lead={lead}
          isOpen={!!builderFor}
          onClose={() => setBuilderFor(null)}
          onEditRequirement={(req) => setRequirement({ studentId: builderFor.student.id, req })}
          onSuccess={() => {
            setBuilderFor(null);
            setRefreshKey((k) => k + 1);
            onUpdate();
          }}
        />
      )}

      {requirement && (
        <AddEditRequirementDialog
          student={students.find((s) => s.id === requirement.studentId)}
          requirement={requirement.req}
          isOpen={!!requirement}
          onClose={() => setRequirement(null)}
          onSuccess={onUpdate}
        />
      )}
    </section>
  );
}

/** One student's quotations with Send to Finance. Used on the lead's Finance tab and on the Mentor's Payment tab. */
export function StudentQuotationList({
  student,
  leadId,
  canCreate,
  mentoring = false,
  refreshKey,
  onEdit,
}: {
  student: any;
  leadId: string;
  canCreate: boolean;
  /** After enrolment: the Mentor sends one quotation per payment, each for a month. */
  mentoring?: boolean;
  refreshKey: number;
  /** Opens the builder on a quotation the Sales Head has to verify. Left out for Mentors: theirs need no check. */
  onEdit?: (quotation: any) => void;
}) {
  const [quotations, setQuotations] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [sending, setSending] = React.useState<any>(null);
  const [withdrawing, setWithdrawing] = React.useState<any>(null);

  const load = React.useCallback(async () => {
    try {
      setLoading(true);
      const data = await getStudentQuotationsAction(student.id);
      setQuotations(Array.isArray(data) ? data : []);
      setError(null);
    } catch (e: any) {
      setError(plainError(e, 'Could not load quotations.'));
    } finally {
      setLoading(false);
    }
  }, [student.id]);

  React.useEffect(() => {
    load();
  }, [load, refreshKey]);

  const replace = (updated: any) => {
    if (updated?.id) setQuotations((list) => list.map((q) => (q.id === updated.id ? updated : q)));
    else load();
  };

  if (loading) {
    return (
      <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading quotations">
        <div className="h-14 animate-pulse rounded-md bg-slate-100" />
        <div className="h-14 animate-pulse rounded-md bg-slate-100" />
      </div>
    );
  }
  if (error) return <p className="p-4 text-sm text-red-700" role="alert">{error}</p>;
  if (quotations.length === 0) {
    return (
      <p className="px-4 py-5 text-sm text-slate-600">
        {canCreate ? 'No quotations yet.' : 'No quotation has been sent to Finance for this student.'}
      </p>
    );
  }

  return (
    <>
      <ul className="divide-y divide-slate-100" aria-label={`Quotations for ${studentNameOf(student) || 'this student'}`}>
        {quotations.map((q) => {
          const sent = !!q.sentToFinanceAt;
          const state = quotationState(q);
          const bill = q.invoices?.[0];
          // Sales works the first sale's bill to the end; the Mentor works the ones after it.
          const mine = canCreate && !!bill && bill.sourceDepartment === (mentoring ? 'ACADEMICS' : 'SALES');
          const pending = state === 'ACCEPTED' || state === 'WAITING' ? pendingPayment(bill) : null;
          const hasOffer = q.offerMonthlyTotal != null;
          return (
            <li key={q.id} className="grid grid-cols-1 gap-3 px-4 py-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.3fr)_auto] sm:items-center" data-testid="quotation-row" data-sent={sent}>
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{q.quotationNumber}</p>
                <p className="truncate text-xs text-slate-500">{fmtIstDate(q.quotationDate)} · by {q.creator?.email || 'Unknown'}</p>
              </div>

              <div className="tabular-nums">
                <p className="text-xs text-slate-500">{amountDueLabel(q.registrationFee)}</p>
                <p className="font-semibold text-slate-900">{money(q.currency, q.totalAmountDue)}</p>
                <p className="text-xs text-slate-600">
                  {money(q.currency, hasOffer ? q.offerMonthlyTotal : q.normalMonthlyTotal)}/month{hasOffer && <span className="ml-1 font-medium text-emerald-700">offer</span>}
                </p>
              </div>

              <div className="min-w-0">
                <QuotationStateChip state={state} />
                {q.feeRemovedReason && <p className="mt-1 text-xs text-slate-600">Registration fee removed: {q.feeRemovedReason}</p>}
                {sent && (
                  <p className="mt-1 truncate text-xs text-slate-600">
                    {q.financeAcceptedAt ? `Accepted ${fmtIstDate(q.financeAcceptedAt)}` : `Sent ${fmtIstDate(q.sentToFinanceAt)}`} · by {senderName(q.sentToFinanceBy)}
                  </p>
                )}
                {pending && !mine && (
                  <p className="mt-1 text-xs font-medium text-amber-800">
                    {money(q.currency, pending.left)} {mentoring ? 'for Sales to collect' : 'still owed'}{bill.dueDate ? `, due ${fmtIstDate(bill.dueDate)}` : ''}
                  </p>
                )}
                {state === 'HEAD_REJECTED' && q.headCheckReason && <p className="mt-1 text-xs text-slate-700">{q.headCheckReason}</p>}
                {state === 'VERIFIED' && q.headCheckBy && <p className="mt-1 truncate text-xs text-slate-600">by {senderName(q.headCheckBy)}</p>}
                {['RETURNED', 'REJECTED', 'WITHDRAWN', 'RESEND'].includes(state) && q.financeDecisionReason && (
                  <p className="mt-1 text-xs text-slate-700">{q.financeDecisionReason}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                {onEdit && <HeadCheckActions quotation={q} leadId={leadId} onEdit={onEdit} onDone={replace} />}
                {canSendToFinance(q, canCreate, quotations, mentoring) && (
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setSending(q)}>
                    <Send className="h-4 w-4" aria-hidden="true" />
                    Parent paid
                  </Button>
                )}
                {mine && state === 'RETURNED' && (
                  <>
                    <BillLink id={bill.id}>Correct payment</BillLink>
                    <Button size="sm" variant="ghost" onClick={() => setWithdrawing(q)}>Withdraw</Button>
                  </>
                )}
                {mine && state !== 'RETURNED' && <BillLink id={bill.id}>{bill.businessId}</BillLink>}
                <Button
                  size="sm"
                  variant="ghost"
                  className="gap-1"
                  aria-label={`Download ${q.quotationNumber} as PDF`}
                  blockedReason={needsHead(q) && 'Sales Head must verify first.'}
                  onClick={() => window.open(`/api/v1/quotations/${q.id}/pdf`, '_blank')}
                >
                  <Download className="h-4 w-4" aria-hidden="true" /> PDF
                </Button>
              </div>

              <QuotationReasons quotation={q} className="sm:col-span-4" />
              {pending && mine && <PendingPaymentBar billId={bill.id} currency={q.currency} pending={pending} onDone={load} />}
            </li>
          );
        })}
      </ul>

      {sending && (
        <SendToFinanceDialog
          quotation={sending}
          leadId={leadId}
          studentName={studentNameOf(student)}
          mentoring={mentoring}
          onClose={() => setSending(null)}
          onSent={replace}
        />
      )}
      {withdrawing && (
        <WithdrawQuotationDialog quotation={withdrawing} leadId={leadId} onClose={() => setWithdrawing(null)} onDone={replace} />
      )}
    </>
  );
}

function BillLink({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <Link href={`/finance/money-in/bills/${id}`} className="text-sm font-medium text-brand-700 hover:underline">
      {children}
    </Link>
  );
}
