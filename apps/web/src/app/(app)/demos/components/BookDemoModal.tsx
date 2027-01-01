'use client';

import * as React from 'react';

import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { canBookDemoForLead } from '@/lib/demo/booking-rules';
import { plainError } from '@/lib/errors/plain-error';
import { leadStatusLabel } from '@/lib/leads/lead-status';

import { getLeadAction, getLeadsAction } from '../../leads/actions';
import { BookDemoDialog } from '../../leads/[id]/components/BookDemoDialog';

const fullName = (p: any) => [p?.firstName, p?.lastName].filter(Boolean).join(' ');
const CLOSED = ['LOST', 'NOT_INTERESTED', 'JUNK'];

/** Books a demo from the Demos page: find the lead, then the same form as on the lead page. */
export function BookDemoModal({ isOpen, onClose, onSuccess }: { isOpen: boolean; onClose: () => void; onSuccess: () => void }) {
  const [search, setSearch] = React.useState('');
  /** Null while nothing has been searched. */
  const [found, setFound] = React.useState<any[] | null>(null);
  const [lead, setLead] = React.useState<any | null>(null);
  const [openingId, setOpeningId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) return;
    setSearch('');
    setFound(null);
    setLead(null);
    setOpeningId(null);
    setError(null);
  }, [isOpen]);

  const text = search.trim();
  React.useEffect(() => {
    setFound(null);
    setError(null);
    if (!isOpen || text.length < 3) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const res = await getLeadsAction(`search=${encodeURIComponent(text)}&limit=10`);
        if (current) setFound(res?.data ?? []);
      } catch (err) {
        if (current) setError(plainError(err, 'Could not search the leads.'));
      }
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [isOpen, text]);

  // The search gives names only; the form needs the children with their subjects and demos.
  const load = async (id: string) => {
    setOpeningId(id);
    setError(null);
    try {
      const full = await getLeadAction(id);
      if (canBookDemoForLead(full)) setLead(full);
      else setError('This family is enrolled. Add the new child or subject on the lead first, then book the demo.');
    } catch (err) {
      setError(plainError(err, 'Could not open this lead.'));
    } finally {
      setOpeningId(null);
    }
  };

  if (isOpen && lead) {
    return <BookDemoDialog lead={lead} isOpen onClose={onClose} onSuccess={onSuccess} onSubjectAdded={() => load(lead.id)} />;
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-slate-800">Book Demo</h2>
        <label className="block text-sm font-medium text-slate-800">
          Find the lead
          <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Parent, student or phone number" className="mt-1.5 font-normal" />
        </label>

        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {text.length >= 3 && !error && (
          found === null ? <p role="status" className="text-sm text-slate-600">Searching…</p>
            : found.length === 0 ? <p role="status" className="text-sm text-slate-600">No lead found.</p>
              : null
        )}
        {found && found.length > 0 && (
          <ul className="space-y-2">
            {found.map((row) => {
              const closed = CLOSED.includes(row.status);
              const children = (row.students ?? []).map(fullName).filter(Boolean).join(', ');
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    disabled={closed || openingId !== null}
                    onClick={() => load(row.id)}
                    className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-left text-sm enabled:hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:bg-slate-50"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium text-slate-900">{fullName(row) || 'No name'}</span>
                      <span className="block text-xs text-slate-600">{[children, row.primaryPhone || row.phone].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="shrink-0 text-right text-xs text-slate-700">
                      {openingId === row.id ? 'Opening…' : leadStatusLabel(row.status)}
                      {closed && <span className="block">Reopen it first</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </Modal>
  );
}
