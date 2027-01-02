"use client";

import * as React from 'react';
import { FileText } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { usePermissions } from '@/components/providers/AuthProvider';
import { getQuotationBuilderAction } from '@/app/(app)/leads/actions';
import { GenerateQuotationDialog } from '@/app/(app)/leads/[id]/components/GenerateQuotationDialog';
import { StudentQuotationList } from '@/app/(app)/leads/[id]/components/LeadQuotations';
import { PANEL, InfoTip, Section } from '../../mentoring-ui';
import { plainError } from '@/lib/errors/plain-error';

/**
 * From the second payment on, the Mentor quotes their own students (owner decision 2026-12-15):
 * sending a quotation with the payment details makes the month's bill and hands the payment to Finance.
 * There is no separate button to make a bill here (owner decision 2027-01-01). No registration fee: Sales collected it with the first payment.
 * The API checks that this person is the student's Mentor (or a head); this only lays it out.
 */
export function MentorBilling({ studentId }: { studentId: string }) {
  const { hasPermission } = usePermissions();
  const canQuote = hasPermission('quotation.create');
  const [builder, setBuilder] = React.useState<{ student: any; lead: any } | null>(null);
  const [opening, setOpening] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [leadId, setLeadId] = React.useState<string>('');

  if (!canQuote && !hasPermission('quotation.read')) return null;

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

  return (
    <Section title="Quotations and bills" aside={<InfoTip about="quotations and bills">When the parent pays, send the quotation to Finance: the monthly bill is made from it. New hours in a quotation become the agreed hours. Do not add a registration fee.</InfoTip>}>
      <div className={`${PANEL} overflow-hidden`} data-testid="mentor-billing">
        {canQuote && <div className="border-b border-slate-100 px-4 py-3">
          <Button size="sm" className="gap-1.5" onClick={openBuilder} disabled={opening} aria-busy={opening}>
            <FileText className="h-4 w-4" aria-hidden="true" />
            {opening ? 'Opening…' : 'Generate Quotation'}
          </Button>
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
