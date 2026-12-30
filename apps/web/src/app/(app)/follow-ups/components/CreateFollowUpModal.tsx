'use client';

import * as React from 'react';
import { businessLocalInputToIso, businessTodayIso } from '@/lib/time';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { createFollowUp, searchLeads } from '../actions';
import { leadLabel } from '../lead-label';
import { showError, showProblem } from '@/lib/errors/notify';
import { isPastFollowUp, PAST_FOLLOW_UP_MESSAGE } from '../follow-up-rules';
import { plainError } from '@/lib/errors/plain-error';

interface CreateFollowUpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export function CreateFollowUpModal({ isOpen, onClose, onSuccess }: CreateFollowUpModalProps) {
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [leadSearch, setLeadSearch] = React.useState('');
  const [leadResults, setLeadResults] = React.useState<any[]>([]);
  const [selectedLead, setSelectedLead] = React.useState<any | null>(null);
  
  const [date, setDate] = React.useState('');
  const [time, setTime] = React.useState('');
  const [remarks, setRemarks] = React.useState('');

  React.useEffect(() => {
    const timer = setTimeout(async () => {
      if (leadSearch.length > 2 && !selectedLead) {
        try {
          const res = await searchLeads(leadSearch);
          setLeadResults(res.data || []);
        } catch (e) {
          showError(e, 'Could not search the leads.');
        }
      } else {
        setLeadResults([]);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [leadSearch, selectedLead]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead) {
      showProblem('Please select a lead first');
      return;
    }
    const dateObj = new Date(businessLocalInputToIso(`${date}T${time}`));
    if (isPastFollowUp(dateObj)) {
      setError(PAST_FOLLOW_UP_MESSAGE);
      return;
    }
    setError(null);
    setIsLoading(true);

    try {
      await createFollowUp(selectedLead.id, {
        scheduledAt: dateObj.toISOString(),
        remarks: remarks || undefined,
      });
      
      onSuccess();
    } catch (err: any) {
      setError(plainError(err, 'Could not create the follow-up.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="p-1">
        <h2 className="text-xl font-bold text-slate-900 mb-4">New Follow-up</h2>

        {error && <div className="mb-4 p-3 bg-red-50 text-red-600 rounded-md text-sm border border-red-100" role="alert">{error}</div>}

        <form onSubmit={handleSubmit} className="space-y-4">
          
          <div className="relative">
            <label className="block text-sm font-medium text-slate-700 mb-1">Select Lead</label>
            {selectedLead ? (
              <div className="flex items-center justify-between p-3 border border-brand-200 bg-brand-50 rounded-md">
                <span className="font-medium text-brand-900">
                  {selectedLead.firstName} {selectedLead.lastName} ({selectedLead.primaryPhone})
                </span>
                <button type="button" onClick={() => { setSelectedLead(null); setLeadSearch(''); }} className="text-slate-400 hover:text-slate-600">
                  ✕
                </button>
              </div>
            ) : (
              <div>
                <Input 
                  type="text" 
                  placeholder="Search lead by name or phone..." 
                  value={leadSearch}
                  onChange={(e) => setLeadSearch(e.target.value)}
                />
                {leadResults.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-white border border-slate-200 rounded-md shadow-lg max-h-48 overflow-y-auto">
                    {leadResults.map(lead => (
                      <button
                        key={lead.id}
                        type="button"
                        onClick={() => {
                          setSelectedLead(lead);
                          setLeadSearch('');
                          setLeadResults([]);
                        }}
                        className="w-full text-left px-4 py-2 text-sm hover:bg-slate-50 focus:bg-slate-50 border-b border-slate-100 last:border-0"
                      >
                        <span className="font-medium">{leadLabel(lead)}</span>
                        <span className="text-slate-500 ml-2">{lead.primaryPhone}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Date</label>
              <Input 
                type="date" 
                required 
                value={date} 
                onChange={(e) => setDate(e.target.value)} 
                min={businessTodayIso()}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Time</label>
              <Input 
                type="time" 
                required 
                value={time} 
                onChange={(e) => setTime(e.target.value)} 
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Remarks (Optional)</label>
            <textarea
              className="w-full px-3 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500 text-sm"
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Context or action items..."
            />
          </div>

          <div className="flex justify-end gap-3 pt-6">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" isLoading={isLoading} blockedReason={!selectedLead && 'Choose a lead first.'}>Create</Button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
