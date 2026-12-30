"use client";

import { fmtDateTimeMedium, businessLocalInputToIso, businessTodayIso } from '@/lib/time';
import * as React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { getFollowUpsAction, createFollowUpAction, completeFollowUpAction, rescheduleFollowUpAction, deleteFollowUpAction } from '../../actions';
import { Calendar, AlertCircle } from 'lucide-react';
import { usePermissions, useAuth } from '@/components/providers/AuthProvider';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Alert } from '@/components/ui/Alert';
import { AddEditStudentDialog } from './AddEditStudentDialog';
import { FollowUpHistory } from './FollowUpHistory';
import { plainError } from '@/lib/errors/plain-error';
import { showLoadError } from '@/lib/errors/notify';
import { isNextFollowUpRequired, canDeleteFollowUp, isPastFollowUp, nextFollowUpHint, noFollowUpNote, PAST_FOLLOW_UP_MESSAGE } from '../../../follow-ups/follow-up-rules';

export function FollowUpManager({ lead, onUpdate }: { lead: any, onUpdate?: () => void }) {
  const [followUps, setFollowUps] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(true);
  const { hasPermission } = usePermissions();
  const { effectiveUser } = useAuth();

  const [isCreateOpen, setIsCreateOpen] = React.useState(false);
  const [isCompleteOpen, setIsCompleteOpen] = React.useState(false);
  const [isRescheduleOpen, setIsRescheduleOpen] = React.useState(false);
  const [isAddSubjectOpen, setIsAddSubjectOpen] = React.useState(false);
  const [activeStudentForSubject, setActiveStudentForSubject] = React.useState<any>(null);
  const [actionLoading, setActionLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Form states
  const [scheduledAt, setScheduledAt] = React.useState('');
  const [remarks, setRemarks] = React.useState('');
  const [classification, setClassification] = React.useState('QUALIFIED');

  // Next follow up states
  const [scheduleNext, setScheduleNext] = React.useState(false);
  const [nextDate, setNextDate] = React.useState('');
  const [nextTime, setNextTime] = React.useState('');
  const [nextRemarks, setNextRemarks] = React.useState('');

  const leadId = lead?.id;

  const loadFollowUps = React.useCallback(async () => {
    if (!leadId) return;
    setLoading(true);
    try {
      const res = await getFollowUpsAction(leadId);
      setFollowUps(res);
    } catch (e) {
      showLoadError(e, 'Could not load the follow-ups.');
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  React.useEffect(() => {
    loadFollowUps();
  }, [loadFollowUps]);

  const activeFup = followUps.length > 0 ? followUps[0] : null;
  const isOverdue = activeFup?.status === 'OVERDUE' || (activeFup && new Date(activeFup.scheduledAt) < new Date());

  const isFollowUpRequired = () => isNextFollowUpRequired(classification, lead.status);
  const nextRequired = isFollowUpRequired();
  const emptyNote = noFollowUpNote(lead);

  // A required next follow-up is ticked and locked on; an optional one starts off.
  React.useEffect(() => {
    if (isCompleteOpen) setScheduleNext(nextRequired);
  }, [isCompleteOpen, nextRequired]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!remarks.trim()) {
      setError("Notes are mandatory for the new follow-up.");
      return;
    }
    // Entered in business time (UAE), whatever the computer's own timezone.
    const at = businessLocalInputToIso(scheduledAt);
    if (isPastFollowUp(at)) {
      setError(PAST_FOLLOW_UP_MESSAGE);
      return;
    }

    setActionLoading(true);
    try {
      await createFollowUpAction(leadId, new Date(at).toISOString(), remarks);
      setIsCreateOpen(false);
      loadFollowUps();
      if (onUpdate) onUpdate();
    } catch (e: any) { setError(plainError(e)); }
    finally { setActionLoading(false); }
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!remarks.trim()) {
      setError("Completion Notes are mandatory. Please provide details about what happened during this interaction.");
      return;
    }

    if (isFollowUpRequired() && !scheduleNext) {
      setError("An active sales process requires a next follow-up. Please schedule the next one or change the classification/status.");
      return;
    }

    if (scheduleNext) {
      if (!nextDate || !nextTime) {
        setError("Next scheduled date & time is required.");
        return;
      }
      if (!nextRemarks.trim()) {
        setError("Next Action Notes are mandatory. Please provide notes for the next follow-up.");
        return;
      }
      // Checked before anything is saved: completing and scheduling the next one are two steps here.
      if (isPastFollowUp(businessLocalInputToIso(`${nextDate}T${nextTime}`))) {
        setError(PAST_FOLLOW_UP_MESSAGE);
        return;
      }
    }

    setActionLoading(true);
    try {
      await completeFollowUpAction(leadId, activeFup.id, classification, remarks);
      if (scheduleNext && nextDate && nextTime) {
        // Entered in business time (UAE), whatever the computer's own timezone.
        await createFollowUpAction(leadId, new Date(businessLocalInputToIso(`${nextDate}T${nextTime}`)).toISOString(), nextRemarks);
      }
      setIsCompleteOpen(false);
      
      // Reset forms
      setScheduleNext(false);
      setNextDate('');
      setNextTime('');
      setNextRemarks('');
      setRemarks('');
      setClassification('QUALIFIED');

      loadFollowUps();
      if (onUpdate) onUpdate();
    } catch (e: any) { setError(plainError(e)); }
    finally { setActionLoading(false); }
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remarks.trim()) {
      setError("Reschedule reason is REQUIRED.");
      return;
    }
    const at = businessLocalInputToIso(scheduledAt);
    if (isPastFollowUp(at)) {
      setError(PAST_FOLLOW_UP_MESSAGE);
      return;
    }

    setActionLoading(true);
    setError(null);
    try {
      await rescheduleFollowUpAction(leadId, activeFup.id, new Date(at).toISOString(), remarks);
      setIsRescheduleOpen(false);
      loadFollowUps();
      if (onUpdate) onUpdate();
    } catch (e: any) { setError(plainError(e)); }
    finally { setActionLoading(false); }
  };

  const handleDelete = async () => {
    if (!activeFup) return;
    if (!window.confirm('Delete this follow-up? This cannot be undone.')) return;
    setActionLoading(true);
    setError(null);
    try {
      await deleteFollowUpAction(leadId, activeFup.id);
      loadFollowUps();
      if (onUpdate) onUpdate();
    } catch (e: any) { setError(plainError(e)); }
    finally { setActionLoading(false); }
  };

  return (
    <div className="space-y-6">
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between py-4 bg-slate-50/50 border-b border-slate-100">
          <CardTitle>Current Follow-up</CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          {loading ? (
            <p className="text-sm text-slate-500 text-center py-4">Loading follow-ups...</p>
          ) : activeFup ? (
            <div className={`p-4 rounded-md border ${isOverdue ? 'bg-rose-50 border-rose-200' : 'bg-amber-50 border-amber-200'} flex items-start gap-4`}>
              <div className="mt-1 shrink-0">
                {isOverdue ? <AlertCircle className="w-6 h-6 text-rose-500" /> : <Calendar className="w-6 h-6 text-amber-500" />}
              </div>
              <div className="flex-1">
                <div className="flex justify-between items-start">
                  <div>
                    <h3 className={`text-lg font-bold ${isOverdue ? 'text-rose-900' : 'text-amber-900'}`}>
                      {isOverdue ? 'Overdue Follow-up' : 'Scheduled Follow-up'}
                    </h3>
                    <p className={`text-sm font-medium ${isOverdue ? 'text-rose-700' : 'text-amber-700'} mt-1`}>
                      Due: {fmtDateTimeMedium(activeFup.scheduledAt)}
                    </p>
                  </div>
                </div>
                {activeFup.remarks && (
                  <p className={`text-sm mt-3 p-3 rounded bg-white/50 border ${isOverdue ? 'border-rose-100 text-rose-800' : 'border-amber-100 text-amber-800'}`}>
                    &quot;{activeFup.remarks}&quot;
                  </p>
                )}
                {error && !isCreateOpen && !isCompleteOpen && !isRescheduleOpen && (
                  <div className="mt-3 p-3 bg-red-50 text-red-600 rounded-md text-sm">{error}</div>
                )}
                <div className="mt-4 flex gap-3">
                  {hasPermission('followup.complete') && (
                    <Button onClick={() => setIsCompleteOpen(true)} className={isOverdue ? 'bg-rose-600 hover:bg-rose-700' : ''}>
                      Complete Action
                    </Button>
                  )}
                  {hasPermission('followup.reschedule') && (
                    <Button variant="outline" onClick={() => setIsRescheduleOpen(true)} className={isOverdue ? 'border-rose-300 text-rose-700 hover:bg-rose-100' : 'border-amber-300 text-amber-700 hover:bg-amber-100'}>
                      Reschedule
                    </Button>
                  )}
                  {canDeleteFollowUp(hasPermission, effectiveUser?.roles) && (
                    <Button variant="ghost" onClick={handleDelete} disabled={actionLoading} className="text-rose-600 hover:text-rose-700 hover:bg-rose-50">
                      Delete
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-center py-10">
              <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <Calendar className="w-6 h-6 text-slate-400" />
              </div>
              <p className="text-base font-medium text-slate-900 mb-2">No active follow-ups</p>
              
              {emptyNote.urgent ? (
                <div className="mb-4">
                  <p className="text-sm text-rose-600 font-medium bg-rose-50 px-3 py-1.5 rounded-full inline-block">
                    {emptyNote.text}
                  </p>
                </div>
              ) : (
                <p className="text-sm text-slate-500 mb-4">{emptyNote.text}</p>
              )}
              
              {hasPermission('followup.create') && (
                <Button onClick={() => setIsCreateOpen(true)}>Create New Follow-up</Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <FollowUpHistory followUps={lead?.followUps || []} />

      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)}>
        <h2 className="text-lg font-bold mb-4">Create Follow-up</h2>
        <form onSubmit={handleCreate} className="space-y-4">
          {error && <div className="p-3 bg-red-50 text-red-600 rounded-md text-sm">{error}</div>}
          <div className="space-y-2">
            <label className="text-sm font-medium">Date & Time (UAE) *</label>
            <Input type="datetime-local" required min={businessTodayIso()} value={scheduledAt} onChange={e => setScheduledAt(e.target.value)} />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">Remarks</label>
            <textarea className="w-full min-h-[80px] p-2 border border-slate-200 rounded-md text-sm" value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Optional context..." />
          </div>
          <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)} disabled={actionLoading}>Cancel</Button>
            <Button type="submit" disabled={actionLoading} blockedReason={!scheduledAt && 'Choose the date and time.'}>Save</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={isCompleteOpen} onClose={() => setIsCompleteOpen(false)}>
        <h2 className="text-lg font-bold mb-4">Complete Follow-up</h2>
        <form onSubmit={handleComplete} className="space-y-4">
          {error && <div className="p-3 bg-red-50 text-red-600 rounded-md text-sm">{error}</div>}
          
          <div className="space-y-2">
            <label className="text-sm font-medium">Outcome Classification</label>
            <Select value={classification} onChange={e => {
              setClassification(e.target.value);
              // Auto-uncheck schedule next if JUNK
              if (e.target.value === 'JUNK') setScheduleNext(false);
            }}>
              <option value="QUALIFIED">Qualified</option>
              <option value="NON_QUALIFIED">Non-Qualified</option>
              <option value="NO_RESPONSE">No Response</option>
              <option value="JUNK">Junk</option>
            </Select>
          </div>
          
          <div className="space-y-2">
            <label className="text-sm font-medium">Completion Notes *</label>
            <textarea className="w-full min-h-[80px] p-2 border border-slate-200 rounded-md text-sm" value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="What happened during this interaction?" />
          </div>
          
          <div className="pt-4 border-t border-slate-100">
            <label className="flex items-start gap-3 cursor-pointer p-3 bg-slate-50 border border-slate-200 rounded-md">
              <input 
                type="checkbox" 
                checked={scheduleNext} 
                onChange={(e) => setScheduleNext(e.target.checked)} 
                disabled={nextRequired}
                className="mt-1 w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <div>
                <span className="text-sm font-medium text-slate-900 block">Schedule Next Follow-up{nextRequired ? ' *' : ''}</span>
                <span className="text-xs text-slate-500">
                  {nextFollowUpHint(classification, lead)}
                </span>
              </div>
            </label>
          </div>

          {scheduleNext && (
            <div className="space-y-4 bg-brand-50/50 p-4 rounded-md border border-brand-100 ml-7">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Next Date *</label>
                  <Input type="date" required={scheduleNext} min={businessTodayIso()} value={nextDate} onChange={e => setNextDate(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Next Time (UAE) *</label>
                  <Input type="time" required={scheduleNext} value={nextTime} onChange={e => setNextTime(e.target.value)} />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium">Next Action Notes *</label>
                <Input value={nextRemarks} onChange={e => setNextRemarks(e.target.value)} placeholder="What's the plan for next time?" />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsCompleteOpen(false)} disabled={actionLoading}>Cancel</Button>
            <Button type="submit" disabled={actionLoading}>Complete Action</Button>
          </div>
          
          <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between bg-slate-50 p-3 rounded-md">
            <div>
              <p className="text-sm font-medium text-slate-700">Need to update Student details?</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => {
              if (lead.students?.length > 0) {
                setActiveStudentForSubject(lead.students[0]);
              } else {
                setActiveStudentForSubject(null);
              }
              setIsAddSubjectOpen(true);
            }}>
              {lead.students?.length > 0 ? '+ Manage Student' : '+ Add Student'}
            </Button>
          </div>
        </form>
      </Modal>

      {isAddSubjectOpen && activeStudentForSubject && (
        <AddEditStudentDialog
          leadId={leadId}
          student={activeStudentForSubject}
          isOpen={isAddSubjectOpen}
          onClose={() => setIsAddSubjectOpen(false)}
          onSuccess={() => {
            if (onUpdate) onUpdate();
            setIsAddSubjectOpen(false);
          }}
        />
      )}

      <Modal isOpen={isRescheduleOpen} onClose={() => setIsRescheduleOpen(false)}>
        <h2 className="text-lg font-bold mb-4">Reschedule Follow-up</h2>
        <form onSubmit={handleReschedule} className="space-y-4">
          {error && <div className="p-3 bg-red-50 text-red-600 rounded-md text-sm">{error}</div>}
          <div className="space-y-2">
            <label className="text-sm font-medium">New Date & Time (UAE) *</label>
            <Input type="datetime-local" required min={businessTodayIso()} value={scheduledAt} onChange={e => setScheduledAt(e.target.value)} />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium">Reschedule Reason *</label>
            <textarea 
              className="w-full min-h-[80px] p-2 border border-slate-200 rounded-md text-sm focus:border-rose-300 focus:ring-rose-200" 
              required 
              value={remarks} 
              onChange={e => setRemarks(e.target.value)} 
              placeholder="Mandatory: Why is this being rescheduled?" 
            />
          </div>
          <div className="flex justify-end gap-2 pt-4 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsRescheduleOpen(false)} disabled={actionLoading}>Cancel</Button>
            <Button type="submit" disabled={actionLoading} blockedReason={!scheduledAt ? 'Choose the date and time.' : !remarks.trim() && 'Write a reason first.'}>Reschedule</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
