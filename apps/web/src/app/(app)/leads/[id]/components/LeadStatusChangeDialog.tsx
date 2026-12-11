"use client";

import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { updateLeadStatusAction } from '../../actions';
import { MANUAL_LEAD_STATUSES, leadStatusLabel } from '@/lib/leads/lead-status';

export function LeadStatusChangeDialog({ leadId, currentStatus, isOpen, onClose, onSuccess }: { leadId: string, currentStatus: string, isOpen: boolean, onClose: () => void, onSuccess: () => void }) {
  const [status, setStatus] = React.useState(currentStatus);
  const [reason, setReason] = React.useState('');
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
      await updateLeadStatusAction(leadId, status, reason);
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
          </p>
        </div>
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
