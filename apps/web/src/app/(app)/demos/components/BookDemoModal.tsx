"use client";

import * as React from 'react';
import { businessLocalInputToIso, istOfUaeInput } from '@/lib/time';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { bookDemo, searchLeads } from '../actions';
import { canBookDemoForLead, childrenForDemo, DEMO_BOOKABLE_LEAD_STATUS_TEXT } from '@/lib/demo/booking-rules';
import { Calendar, User, ArrowRight, Video, Search } from 'lucide-react';
import { showError, showProblem } from '@/lib/errors/notify';

interface BookDemoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  initialLead?: any;
}

const leadStageText = (status?: string) => {
  const text = (status ?? 'Unknown').replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function BookDemoModal({ isOpen, onClose, onSuccess, initialLead }: BookDemoModalProps) {
  const [isLoading, setIsLoading] = React.useState(false);
  const [leadSearch, setLeadSearch] = React.useState('');
  const [leadResults, setLeadResults] = React.useState<any[]>([]);
  const [selectedLead, setSelectedLead] = React.useState<any | null>(initialLead || null);
  
  const [selectedStudent, setSelectedStudent] = React.useState<string>('');
  const [selectedRequirement, setSelectedRequirement] = React.useState<string>('');
  
  const [date, setDate] = React.useState('');
  const [startTime, setStartTime] = React.useState('');
  const [endTime, setEndTime] = React.useState('');

  React.useEffect(() => {
    if (initialLead) {
      setSelectedLead(initialLead);
      if (initialLead.students?.length === 1) {
        setSelectedStudent(initialLead.students[0].id);
        if (initialLead.students[0].requirements?.length > 0) {
          setSelectedRequirement(initialLead.students[0].requirements[0].id);
        }
      }
    }
  }, [initialLead]);

  React.useEffect(() => {
    const timer = setTimeout(async () => {
      if (leadSearch.length > 2 && !selectedLead && !initialLead) {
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
  }, [leadSearch, selectedLead, initialLead]);

  let duration = 0;
  if (date && startTime && endTime) {
    const start = new Date(businessLocalInputToIso(`${date}T${startTime}`));
    const end = new Date(businessLocalInputToIso(`${date}T${endTime}`));
    duration = (end.getTime() - start.getTime()) / 60000;
  }

  const handleStartTimeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newStart = e.target.value;
    setStartTime(newStart);
    if (newStart && !endTime) {
      const [hours, minutes] = newStart.split(':').map(Number);
      let endHours = hours + 1;
      if (endHours >= 24) endHours = 23;
      setEndTime(`${endHours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canBookDemoForLead(selectedLead)) {
      showProblem('This lead is closed, so a demo cannot be booked.');
      return;
    }

    if (!selectedStudent || !selectedRequirement) {
      showProblem('Choose the student and subject.');
      return;
    }
    
    if (duration < 15) {
      showProblem('The demo must be at least 15 minutes long.');
      return;
    }

    setIsLoading(true);

    try {
      const dateObj = new Date(businessLocalInputToIso(`${date}T${startTime}`));
      await bookDemo({
        studentId: selectedStudent,
        requirementId: selectedRequirement,
        scheduledAt: dateObj.toISOString(),
        durationMinutes: duration,
      });
      
      onSuccess();
    } catch (err: any) {
      showError(err, 'Could not book demo.');
    } finally {
      setIsLoading(false);
    }
  };

  const getStudentOptions = () => {
    if (!selectedLead || !selectedLead.students) return [];
    return childrenForDemo<any>(selectedLead);
  };

  const getRequirementOptions = () => {
    if (!selectedLead || !selectedStudent) return [];
    const student = getStudentOptions().find((s: any) => s.id === selectedStudent);
    if (!student || !student.requirements) return [];
    return student.requirements;
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100 mt-2">
        <div className="h-10 w-10 bg-brand-50 text-brand-600 rounded-xl flex items-center justify-center">
          <Video className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-800">Book Demo</h2>
          <p className="text-sm text-slate-500">Schedule a trial session for the student</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        
        {!initialLead && (
          <div className="space-y-4 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
            <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-2">
              <Search className="w-4 h-4 text-slate-400" />
              Search Lead
            </h3>
            {!selectedLead ? (
              <div className="relative">
                <Input 
                  value={leadSearch}
                  onChange={(e) => setLeadSearch(e.target.value)}
                  placeholder="Search by name, email, or phone..."
                />
                {leadResults.length > 0 && (
                  <div className="absolute z-10 w-full mt-1 bg-white border border-slate-200 rounded-md shadow-lg max-h-60 overflow-auto">
                    {leadResults.map((lead) => {
                      const isEligible = canBookDemoForLead(lead);
                      return (
                        <button
                          key={lead.id}
                          type="button"
                          disabled={!isEligible}
                          className={`w-full text-left px-4 py-2 text-sm flex items-center justify-between ${
                            isEligible ? 'hover:bg-slate-50 focus:bg-slate-50 cursor-pointer' : 'cursor-not-allowed bg-slate-50'
                          }`}
                          onClick={() => {
                            if (!isEligible) return;
                            setSelectedLead(lead);
                            if (lead.students?.length === 1) {
                              setSelectedStudent(lead.students[0].id);
                              if (lead.students[0].requirements?.length > 0) {
                                setSelectedRequirement(lead.students[0].requirements[0].id);
                              } else {
                                setSelectedRequirement('');
                              }
                            } else {
                              setSelectedStudent('');
                              setSelectedRequirement('');
                            }
                          }}
                        >
                          <div>
                            <div className="font-medium text-slate-900">{lead.firstName} {lead.lastName}</div>
                            <div className="text-slate-500 text-xs">{lead.email || lead.phone}</div>
                          </div>
                          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                            isEligible ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'
                          }`}>
                            {leadStageText(lead.status)}{isEligible ? '' : ['ENROLLED', 'PAID'].includes(lead.status) ? ': add the new child or subject first' : ': reopen the lead first'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between p-3 bg-white border border-slate-200 rounded-md">
                <div>
                  <div className="text-sm font-medium text-slate-900 flex items-center gap-2">
                    {selectedLead.firstName} {selectedLead.lastName}
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                      canBookDemoForLead(selectedLead) ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'
                    }`}>
                      {selectedLead.status || 'UNKNOWN'}
                    </span>
                  </div>
                </div>
                <button 
                  type="button" 
                  onClick={() => { setSelectedLead(null); setSelectedStudent(''); setSelectedRequirement(''); }}
                  className="text-xs text-red-600 hover:text-red-700 font-medium bg-red-50 px-2 py-1 rounded"
                >
                  Change
                </button>
              </div>
            )}
          </div>
        )}

        {selectedLead && !canBookDemoForLead(selectedLead) && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-sm">
            This lead is currently in <strong>{selectedLead.status || 'UNKNOWN'}</strong> status. Demos can be booked when the lead is <strong>{DEMO_BOOKABLE_LEAD_STATUS_TEXT}</strong>.
          </div>
        )}

        {selectedLead && (
          <div className="space-y-4 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
            <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-2">
              <User className="w-4 h-4 text-slate-400" />
              Student Details
            </h3>
            
            <div className="grid gap-4">
              <div>
                <label className="text-sm font-medium text-slate-700 mb-1.5 block">Student *</label>
                <select 
                  value={selectedStudent}
                  onChange={(e) => {
                    const newStudentId = e.target.value;
                    setSelectedStudent(newStudentId);
                    const stu = selectedLead?.students?.find((s: any) => s.id === newStudentId);
                    if (stu?.requirements?.length > 0) {
                      setSelectedRequirement(stu.requirements[0].id);
                    } else {
                      setSelectedRequirement('');
                    }
                  }}
                  className="flex h-10 w-full items-center justify-between rounded-md border border-slate-300 bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                  required
                >
                  <option value="">Select a student...</option>
                  {getStudentOptions().map((s: any) => (
                    <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>
                  ))}
                </select>
              </div>

              {selectedStudent && (
                <div>
                  <label className="text-sm font-medium text-slate-700 mb-1.5 block">Requirement *</label>
                  <select 
                    value={selectedRequirement}
                    onChange={(e) => setSelectedRequirement(e.target.value)}
                    className="flex h-10 w-full items-center justify-between rounded-md border border-slate-300 bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
                    required
                  >
                    <option value="">Select a requirement...</option>
                    {getRequirementOptions().map((r: any) => (
                      <option key={r.id} value={r.id}>
                        {r.subject?.name} - {r.grade?.name} ({r.curriculum?.name})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {getStudentOptions().length === 0 && (
                <div className="p-3 bg-amber-50 text-amber-800 rounded-lg text-sm border border-amber-200">
                  This Lead does not have an enrolled Student and Requirement yet. Please add them from the Lead Detail page first.
                </div>
              )}
            </div>
          </div>
        )}

        <div className="space-y-4 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
          <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-2">
            <Calendar className="w-4 h-4 text-slate-400" />
            Schedule Time
          </h3>
          
          <div>
            <label className="text-sm font-medium text-slate-700 mb-1.5 block">Date *</label>
            <Input 
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              disabled={!selectedRequirement}
              className="w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-slate-700 mb-1.5 block">From (UAE time) *</label>
              <div className="relative">
                <Input 
                  type="time"
                  value={startTime}
                  onChange={handleStartTimeChange}
                  required
                  disabled={!selectedRequirement}
                  className="w-full"
                />
              </div>
            </div>
            <div>
              <label className="text-sm font-medium text-slate-700 mb-1.5 block">To (UAE time) *</label>
              <div className="relative">
                <Input 
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  required
                  disabled={!selectedRequirement}
                  className="w-full"
                />
              </div>
            </div>
          </div>
          
          {duration > 0 && (
            <div className={`text-sm mt-2 flex items-center gap-2 ${duration < 15 ? 'text-red-500' : 'text-slate-500'}`}>
              <ArrowRight className="w-4 h-4" />
              <span><span className="font-semibold">{duration} minutes</span>, {istOfUaeInput(date, startTime, endTime)}</span>
            </div>
          )}
          {duration < 0 && (
            <div className="text-sm mt-2 text-red-500 flex items-center gap-2">
              <ArrowRight className="w-4 h-4" />
              End time must be after start time
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
          <Button type="button" variant="outline" onClick={onClose} className="w-24">
            Cancel
          </Button>
          <Button 
            type="submit" 
            isLoading={isLoading} 
            blockedReason={
              !selectedLead ? 'Choose a lead first.'
                : !canBookDemoForLead(selectedLead) ? 'This lead is closed, so a demo cannot be booked.'
                  : !selectedRequirement ? 'Choose the student and subject.'
                    : !date || !startTime || !endTime ? 'Choose the date and times.'
                      : duration <= 0 && 'The end time must be after the start time.'
            }
            className="w-32"
          >
            {isLoading ? 'Booking...' : 'Book Demo'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
