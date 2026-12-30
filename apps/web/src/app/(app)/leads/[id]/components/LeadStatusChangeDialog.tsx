"use client";

import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { updateLeadStatusAction } from '../../actions';
import { CLOSED_LEAD_STATUSES, MANUAL_LEAD_STATUSES, leadStatusLabel, type OpenDemo } from '@/lib/leads/lead-status';
import { fmtDateTimeMedium } from '@/lib/time';

export function LeadStatusChangeDialog({ leadId, currentStatus, openDemos = [], isOpen, onClose, onSuccess }: { leadId: string, currentStatus: string, openDemos?: OpenDemo[], isOpen: boolean, onClose: () => void, onSuccess: () => void }) {
  const [status, setStatus] = React.useState(currentStatus);
  const [reason, setReason] = React.useState('');
  const [cancelDemos, setCancelDemos] = React.useState(true);
  const closing = CLOSED_LEAD_STATUSES.includes(status) && status !== currentStatus && openDemos.length > 0;
  const [loading, setLoading] = React.useState(false);

  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setError('A reason is required for status changes.');
      return;
    }
    
    setLoading(true);
    setError(null);
    try {
      const res = await updateLeadStatusAction(leadId, status, reason, closing && cancelDemos);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      onSuccess();
      onClose();
    } catch (e: any) {
      setError(e.message || 'Failed to update status');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <h2 className="text-lg font-bold mb-4">Change Status</h2>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div className="p-3 bg-red-50 text-red-600 rounded-md text-sm">{error}</div>}
        <div>
          <label htmlFor="lead-new-status" className="text-sm font-medium">New Status</label>
          <Select id="lead-new-status" value={status} onChange={e => setStatus(e.target.value)}>
            {!MANUAL_LEAD_STATUSES.includes(status) && (
              <option value={status} disabled>{leadStatusLabel(status)} (set by the system)</option>
            )}
            {MANUAL_LEAD_STATUSES.map((s) => (
              <option key={s} value={s}>{leadStatusLabel(s)}</option>
            ))}
          </Select>
          <p className="mt-1 text-xs text-slate-500">
            Demo Booked and Demo Completed are set automatically by the demos. Enrolled needs at least one completed demo.
            {status === 'ENROLLED' && currentStatus !== 'ENROLLED' && ' Without a verified payment, classes pause after 3 hours.'}
          </p>
        </div>
        {closing && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-medium">{openDemos.length === 1 ? 'This lead still has an open demo' : `This lead still has ${openDemos.length} open demos`}</p>
            <ul className="mt-1 space-y-0.5 text-xs">
              {openDemos.map((d) => (
                <li key={d.id}>{[d.businessId, d.label, d.scheduledAt && fmtDateTimeMedium(d.scheduledAt)].filter(Boolean).join(' · ')}</li>
              ))}
            </ul>
            <label className="mt-2 flex items-center gap-2 font-medium">
              <input type="checkbox" checked={cancelDemos} onChange={(e) => setCancelDemos(e.target.checked)} className="h-4 w-4" />
              {openDemos.length === 1 ? 'Cancel this demo' : 'Cancel these demos'}
            </label>
          </div>
        )}
        <div>
          <label htmlFor="lead-status-reason" className="text-sm font-medium">Reason *</label>
          <Input id="lead-status-reason" required value={reason} onChange={e => setReason(e.target.value)} placeholder="Required reason for change..." />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={loading}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
