'use client';

import { fmtDateTimeMedium, businessLocalInputToIso, businessTodayIso } from '@/lib/time';
import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { completeFollowUp } from '../actions';
import { leadLabel } from '../lead-label';
import { isNextFollowUpRequired, isPastFollowUp, PAST_FOLLOW_UP_MESSAGE } from '../follow-up-rules';

function formatDate(dateStr: string) {
  const d = new Date(dateStr);
  return fmtDateTimeMedium(d);
}

interface CompleteFollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  followUp: any;
  onSuccess: () => void;
}

export function CompleteFollowUpModal({ isOpen, onClose, followUp, onSuccess }: CompleteFollowUpModalProps) {
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [classification, setClassification] = React.useState('QUALIFIED');
  const [remarks, setRemarks] = React.useState('');
  
  const [scheduleNext, setScheduleNext] = React.useState(true);
  const [nextDate, setNextDate] = React.useState('');
  const [nextTime, setNextTime] = React.useState('');
  const [nextRemarks, setNextRemarks] = React.useState('');

  // Same rule as the lead page: a next follow-up is mandatory until the lead is
  // Not Interested, No Response, Lost, Junk or Paid, or the outcome is Junk.
  const nextRequired = isNextFollowUpRequired(classification, followUp.lead?.status);

  React.useEffect(() => {
    setScheduleNext(nextRequired);
  }, [nextRequired]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!remarks.trim()) {
      setError('Completion Notes are mandatory. Please detail the outcome.');
      return;
    }

    if (nextRequired && !scheduleNext) {
      setError('An active sales process requires a next follow-up. Schedule the next one, or set the outcome to Junk / close the lead first.');
      return;
    }

    if (scheduleNext) {
      if (!nextDate || !nextTime) {
        setError('Next Date and Time are required.');
        return;
      }
      if (!nextRemarks.trim()) {
        setError('Next Action Notes are mandatory.');
        return;
      }
      if (isPastFollowUp(businessLocalInputToIso(`${nextDate}T${nextTime}`))) {
        setError(PAST_FOLLOW_UP_MESSAGE);
        return;
      }
    }

    setIsLoading(true);

    try {
      const data: any = {
        classification,
        remarks: remarks || undefined,
      };

      if (scheduleNext && nextDate && nextTime) {
        // Construct ISO string
        const dateObj = new Date(businessLocalInputToIso(`${nextDate}T${nextTime}`));
        data.nextFollowUpAt = dateObj.toISOString();
        data.nextFollowUpRemarks = nextRemarks || undefined;
      }

      await completeFollowUp(followUp.leadId, followUp.id, data);
      
      onSuccess();
    } catch (err: any) {
      setError(err.message || 'Failed to complete follow-up');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="p-1">
        <h2 className="text-xl font-bold text-slate-900 mb-4">Complete Follow-up</h2>
        
        {error && (
          <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-md text-sm border border-red-100">
            {error}
          </div>
        )}

        <div className="mb-6 p-3 bg-slate-50 rounded-lg text-sm border border-slate-100">
          <p className="font-medium text-slate-700">
            {leadLabel(followUp.lead)}
          </p>
          <p className="text-slate-500 mt-1">
            Scheduled: {formatDate(followUp.scheduledAt)}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Result Classification</label>
            <Select 
              value={classification} 
              onChange={(e) => setClassification(e.target.value)}
              required
            >
              <option value="QUALIFIED">Qualified</option>
              <option value="NON_QUALIFIED">Non-Qualified</option>
              <option value="NO_RESPONSE">No Response</option>
              <option value="JUNK">Junk</option>
            </Select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Completion Notes *</label>
            <textarea
              className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm"
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="What happened during this interaction?"
              required
            />
          </div>

          {classification !== 'JUNK' && (
            <div className="pt-4 border-t border-slate-100 mt-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Schedule Next Follow-up{nextRequired ? ' *' : ''}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {nextRequired ? 'Required while the lead is active.' : 'Optional: this lead is closed.'}
                  </p>
                </div>
                <input 
                  type="checkbox" 
                  checked={scheduleNext} 
                  disabled={nextRequired}
                  onChange={(e) => setScheduleNext(e.target.checked)}
                  className="rounded text-brand-600 focus:ring-brand-500"
                />
              </div>
              
              {scheduleNext && (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Date</label>
                      <Input 
                        type="date" 
                        required 
                        value={nextDate} 
                        onChange={(e) => setNextDate(e.target.value)} 
                        min={businessTodayIso()}
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-1">Time</label>
                      <Input 
                        type="time" 
                        required 
                        value={nextTime} 
                        onChange={(e) => setNextTime(e.target.value)} 
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">Next Action Notes *</label>
                    <textarea
                      className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm"
                      rows={2}
                      value={nextRemarks}
                      onChange={(e) => setNextRemarks(e.target.value)}
                      required
                    />
                  </div>
                </>
              )}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-6">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" isLoading={isLoading}>Complete</Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
