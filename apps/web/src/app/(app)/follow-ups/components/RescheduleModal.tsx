'use client';

import { fmtDateTimeMedium, businessLocalInputToIso, businessTodayIso } from '@/lib/time';
import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { rescheduleFollowUp } from '../actions';
import { leadLabel } from '../lead-label';
import { isPastFollowUp, PAST_FOLLOW_UP_MESSAGE } from '../follow-up-rules';
import { plainError } from '@/lib/errors/plain-error';

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  return fmtDateTimeMedium(d);
}

interface RescheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  followUp: any;
  onSuccess: () => void;
}

export function RescheduleModal({ isOpen, onClose, followUp, onSuccess }: RescheduleModalProps) {
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  
  const [date, setDate] = React.useState('');
  const [time, setTime] = React.useState('');
  const [reason, setReason] = React.useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const dateObj = new Date(businessLocalInputToIso(`${date}T${time}`));
    if (isPastFollowUp(dateObj)) {
      setError(PAST_FOLLOW_UP_MESSAGE);
      return;
    }
    setError(null);
    setIsLoading(true);

    try {
      await rescheduleFollowUp(followUp.leadId, followUp.id, {
        newScheduledAt: dateObj.toISOString(),
        reason: reason.trim(),
      });
      
      onSuccess();
    } catch (err: any) {
      setError(plainError(err, 'Could not reschedule the follow-up.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="p-1">
        <h2 className="text-xl font-bold text-slate-900 mb-4">Reschedule Follow-up</h2>
        
        <div className="mb-6 p-3 bg-slate-50 rounded-lg text-sm border border-slate-100">
          <p className="font-medium text-slate-700">
            {leadLabel(followUp.lead)}
          </p>
          <p className="text-slate-500 mt-1 line-through opacity-70">
            Current: {formatDate(followUp.scheduledAt)}
          </p>
        </div>

        {error && <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-md text-sm border border-red-100" role="alert">{error}</div>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">New Date</label>
              <Input 
                type="date" 
                required 
                value={date} 
                onChange={(e) => setDate(e.target.value)} 
                min={businessTodayIso()}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">New Time</label>
              <Input 
                type="time" 
                required 
                value={time} 
                onChange={(e) => setTime(e.target.value)} 
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Reason for rescheduling *</label>
            <Input 
              type="text" 
              required
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Client requested a different time"
            />
          </div>

          <div className="flex justify-end gap-3 pt-6">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" isLoading={isLoading} blockedReason={!reason.trim() && 'Write a reason first.'}>Reschedule</Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
