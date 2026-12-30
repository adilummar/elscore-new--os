'use client';

import { fmtIstDateTime, istOfUaeInput, businessLocalInputToIso, toBusinessLocalInput } from '@/lib/time';
import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { rescheduleDemo } from '../actions';
import { Calendar, Clock, ArrowRight, Video } from 'lucide-react';
import { showError, showProblem } from '@/lib/errors/notify';

interface RescheduleDemoModalProps {
  isOpen: boolean;
  onClose: () => void;
  demo: any;
  onSuccess: () => void;
}

export function RescheduleDemoModal({ isOpen, onClose, demo, onSuccess }: RescheduleDemoModalProps) {
  const [isLoading, setIsLoading] = React.useState(false);
  const [date, setDate] = React.useState('');
  const [startTime, setStartTime] = React.useState('');
  const [endTime, setEndTime] = React.useState('');
  const [reason, setReason] = React.useState('');

  React.useEffect(() => {
    if (demo && isOpen) {
      // Prefill in business time (UAE), whatever the computer's own timezone.
      const start = toBusinessLocalInput(demo.scheduledAt);
      setDate(start.slice(0, 10));
      setStartTime(start.slice(11, 16));

      const durationMin = demo.durationMinutes || 60;
      const end = toBusinessLocalInput(new Date(new Date(demo.scheduledAt).getTime() + durationMin * 60000));
      setEndTime(end.slice(11, 16));
      
      setReason('');
    }
  }, [demo, isOpen]);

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
    if (duration < 15) {
      showProblem('The demo must be at least 15 minutes long.');
      return;
    }

    const dateObj = new Date(businessLocalInputToIso(`${date}T${startTime}`));
    // The server refuses a time that has already passed; say so before sending.
    if (Number.isNaN(dateObj.getTime()) || dateObj.getTime() < Date.now()) {
      showProblem('This time has already passed. Choose a later time for the demo.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await rescheduleDemo(demo.id, {
        scheduledAt: dateObj.toISOString(),
        durationMinutes: duration,
        reason
      });
      if (res && res.success === false) {
        showProblem(res.error || 'Could not reschedule demo.');
        return;
      }
      onSuccess();
    } catch (err: any) {
      showError(err, 'Could not reschedule demo.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100 mt-2">
        <div className="h-10 w-10 bg-brand-50 text-brand-600 rounded-xl flex items-center justify-center">
          <Calendar className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-800">Reschedule Demo</h2>
          <p className="text-sm text-slate-500">Update demo timing for the student</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl text-sm">
          <p className="font-medium text-slate-700 flex items-center gap-2">
             <Video className="w-4 h-4 text-slate-400" />
            {demo?.student?.firstName} {demo?.student?.lastName}
          </p>
          <p className="text-slate-500 line-through mt-2 pl-6">
            Current: {demo?.scheduledAt ? fmtIstDateTime(new Date(demo.scheduledAt)) : ''}
          </p>
        </div>
        {(demo?.booking?.sessions?.length ?? 0) > 1 && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="combined-booking-note">
            This older demo covers {demo.booking.sessions.length} subjects ({demo.booking.sessions.map((x: any) => x.subject?.name).filter(Boolean).join(', ')}).
            They move together: the new time is when the first subject starts, and each subject keeps its own length and order.
          </p>
        )}

        <div className="space-y-4 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
          <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-2">
            <Clock className="w-4 h-4 text-slate-400" />
            New Schedule Time
          </h3>
          
          <div>
            <label className="text-sm font-medium text-slate-700 mb-1.5 block">New Date *</label>
            <Input 
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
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
                  className="w-full"
                />
              </div>
            </div>
          </div>
          
          {duration > 0 && (
            <div className={`text-sm mt-2 flex items-center gap-2 ${duration < 15 ? 'text-red-600' : 'text-slate-600'}`}>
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

        <div className="space-y-4">
          <label className="text-sm font-medium text-slate-700 block">Reason for updating *</label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full px-3 py-2 bg-surface border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 transition-colors"
            rows={3}
            required
            placeholder="Please provide a reason..."
          />
        </div>

        <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
          <Button type="button" variant="outline" onClick={onClose} className="w-24">
            Cancel
          </Button>
          <Button 
            type="submit" 
            isLoading={isLoading}
            blockedReason={!date || !startTime || !endTime ? 'Choose the new date and times.' : duration <= 0 ? 'The end time must be after the start time.' : !reason && 'Choose a reason.'}
            className="w-32"
          >
            {isLoading ? 'Updating...' : 'Reschedule'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
