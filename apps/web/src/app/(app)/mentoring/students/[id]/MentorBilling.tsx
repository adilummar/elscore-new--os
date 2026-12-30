"use client";

import * as React from 'react';
import Link from 'next/link';
import { FileText, Receipt } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { usePermissions } from '@/components/providers/AuthProvider';
import { getQuotationBuilderAction } from '@/app/(app)/leads/actions';
import { GenerateQuotationDialog } from '@/app/(app)/leads/[id]/components/GenerateQuotationDialog';
import { StudentQuotationList } from '@/app/(app)/leads/[id]/components/LeadQuotations';
import { PANEL, InfoTip, Section } from '../../mentoring-ui';
import { plainError } from '@/lib/errors/plain-error';

/**
 * From the second payment on, the Mentor quotes and bills their own students (owner decision 2026-12-15):
 * sending a quotation with the payment details makes the month's bill and hands the payment to Finance.
 * "Create monthly bill" stays for billing before the parent has paid. No registration fee: Sales collected it with the first payment.
 * The API checks that this person is the student's Mentor (or a head); this only lays it out.
 */
export function MentorBilling({ studentId, activationId }: { studentId: string; activationId: string }) {
  const { hasPermission } = usePermissions();
  const canQuote = hasPermission('quotation.create');
  const canBill = hasPermission('finance.bill.create.academics');
  const [builder, setBuilder] = React.useState<{ student: any; lead: any } | null>(null);
  const [opening, setOpening] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [leadId, setLeadId] = React.useState<string>('');

  if (!canQuote && !canBill && !hasPermission('quotation.read')) return null;

  const openBuilder = async () => {
    setOpening(true);
    setError(null);
    try {
      const data = await getQuotationBuilderAction(studentId);
      setLeadId(data.lead?.id ?? '');
      setBuilder(data);
    } catch (e: any) {
      setError(plainError(e, 'Could not open the Quotation Builder.'));
    } finally {
      setOpening(false);
    }
  };

  const billHref = `/finance/money-in/new?student=${encodeURIComponent(studentId)}&from=${encodeURIComponent(`/mentoring/students/${activationId}?tab=payment`)}`;

  return (
    <Section title="Quotations and bills" aside={<InfoTip about="quotations and bills">When the parent pays, send the quotation to Finance: the monthly bill is made from it. New hours in a quotation become the agreed hours. Do not add a registration fee.</InfoTip>}>
      <div className={`${PANEL} overflow-hidden`} data-testid="mentor-billing">
        {(canQuote || canBill) && <div className="border-b border-slate-100 px-4 py-3">
          <div className="flex flex-wrap gap-2">
            {canQuote && (
              <Button size="sm" className="gap-1.5" onClick={openBuilder} disabled={opening} aria-busy={opening}>
                <FileText className="h-4 w-4" aria-hidden="true" />
                {opening ? 'Opening…' : 'Generate Quotation'}
              </Button>
            )}
            {canBill && (
              <Link
                href={billHref}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                <Receipt className="h-4 w-4" aria-hidden="true" />
                Create monthly bill
              </Link>
            )}
          </div>
        </div>}
        {error && <p role="alert" className="px-4 pt-3 text-sm text-red-700">{error}</p>}
        <StudentQuotationList student={{ id: studentId }} leadId={leadId} canCreate={canQuote} mentoring refreshKey={refreshKey} />
      </div>

      {builder && (
        <GenerateQuotationDialog
          student={builder.student}
          lead={builder.lead}
          isOpen={!!builder}
          onClose={() => setBuilder(null)}
          onSuccess={() => {
            setBuilder(null);
            setRefreshKey((k) => k + 1);
          }}
        />
      )}
    </Section>
  );
}
