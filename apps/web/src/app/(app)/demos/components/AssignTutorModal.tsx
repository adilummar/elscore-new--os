'use client';

import { fmtIstDateTime } from '@/lib/time';
import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { TutorComplaints } from '@/components/tutor/TutorComplaints';
import { Sparkles, Check, User, Clock } from 'lucide-react';
import { assignTutor, searchTutors, getTutorSuggestions } from '../actions';
import { plainError } from '@/lib/errors/plain-error';
import { TutorDetailsButton } from './TutorDetailsButton';

interface AssignTutorModalProps {
  isOpen: boolean;
  onClose: () => void;
  demo: any;
  onSuccess: () => void;
  /** One subject session of the booking: the dialog assigns or changes the tutor of that session only. */
  session?: any;
}

function personName(p: any): string | null {
  if (!p) return null;
  return `${p.firstName || p.employee?.firstName || ''} ${p.lastName || p.employee?.lastName || ''}`.trim() || p.email || null;
}

export function AssignTutorModal({ isOpen, onClose, demo, onSuccess, session }: AssignTutorModalProps) {
  const [isLoading, setIsLoading] = React.useState(false);
  const [suggestionsLoading, setSuggestionsLoading] = React.useState(false);
  const [suggestions, setSuggestions] = React.useState<any[]>([]);

  const [search, setSearch] = React.useState('');
  const [results, setResults] = React.useState<any[]>([]);
  const [selectedTutor, setSelectedTutor] = React.useState<any | null>(null);
  const [reason, setReason] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  // A demo that already has a tutor: this dialog changes the tutor (owner decision 2026-12-11).
  // For one session, the session's own active tutor counts, not the demo's.
  const sessionTutor = session?.tutorAssignments?.[0]?.tutor ?? null;
  const currentTutorId: string | null = session
    ? sessionTutor?.id || session.tutorAssignments?.[0]?.tutorId || null
    : demo?.tutor?.id || demo?.tutorId || null;
  const currentTutorName: string | null = session ? personName(sessionTutor) : personName(demo?.tutor);
  const isChange = Boolean(currentTutorId);
  const subjectName = session ? session.subject?.name : demo?.subject?.name;
  const gradeName = session ? session.grade?.name : demo?.grade?.name;
  const curriculumName = session ? session.curriculum?.name : demo?.curriculum?.name;
  const startsAt = session ? session.scheduledStart : demo?.scheduledAt;

  React.useEffect(() => {
    if (isOpen) {
      setReason('');
      setError(null);
    }
  }, [isOpen]);

  React.useEffect(() => {
    if (isOpen && demo?.id) {
      setSuggestionsLoading(true);
      getTutorSuggestions(demo.id)
        .then((res) => {
          setSuggestions(Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []);
        })
        .catch((e) => {
          setError(plainError(e, 'Could not load the suggested tutors.'));
          setSuggestions([]);
        })
        .finally(() => setSuggestionsLoading(false));
    } else {
      setSuggestions([]);
      setSelectedTutor(null);
      setSearch('');
    }
  }, [isOpen, demo?.id]);

  React.useEffect(() => {
    const timer = setTimeout(async () => {
      if (search.length > 1 && !selectedTutor) {
        try {
          const res = await searchTutors(search);
          const list = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
          setResults(list);
        } catch (e) {
          setError(plainError(e, 'Could not search the tutors.'));
        }
      } else {
        setResults([]);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [search, selectedTutor]);

  const handleAssign = async (tutorId: string) => {
    if (tutorId === currentTutorId) {
      setError('This tutor is already assigned. Choose a different tutor.');
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await assignTutor(demo.id, tutorId, isChange ? reason.trim() || undefined : undefined, session?.id);
      if (res && res.success === false) {
        setError(res.error || (isChange ? 'Could not change the tutor. Try again.' : 'Could not assign the tutor. Try again.'));
        return;
      }
      onSuccess();
    } catch (err: any) {
      setError(plainError(err, (isChange ? 'Could not change the tutor. Try again.' : 'Could not assign the tutor. Try again.')));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTutor) return;
    await handleAssign(selectedTutor.id);
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <h2 className="text-lg font-bold mb-3">{isChange ? 'Change tutor' : 'Assign Tutor'}</h2>

      {isChange && (
        <div className="mb-4 space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="text-amber-900">
            Current tutor: <span className="font-semibold">{currentTutorName ?? 'Assigned'}</span>. Both tutors are told about the change.
            {currentTutorId && <TutorDetailsButton tutorId={currentTutorId} name={currentTutorName ?? undefined} />}
          </p>
          <div>
            <label htmlFor="change-tutor-reason" className="mb-1 block text-xs font-medium text-amber-900">
              Reason for the change (optional)
            </label>
            <Input
              id="change-tutor-reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Tutor is unwell, parent asked for a female tutor"
              className="bg-white"
            />
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="p-3 bg-slate-50 border border-slate-100 rounded-lg text-sm mb-4">
        <div className="flex items-center justify-between">
          <p className="font-semibold text-slate-800">
            {session ? `Session ${session.sessionOrder}: ` : ''}{subjectName || 'Subject'} - {gradeName || 'Grade'}
          </p>
          {curriculumName && (
            <span className="text-xs font-medium text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded">
              {curriculumName}
            </span>
          )}
        </div>
        <p className="text-slate-500 text-xs mt-1 flex items-center gap-1">
          <Clock className="w-3.5 h-3.5" />
          {startsAt ? fmtIstDateTime(new Date(startsAt)) : ''}
        </p>
      </div>

      <div className="space-y-4">
        {/* Automatic Suggestions Section */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-brand-500" />
              Recommended Tutors
            </span>
            {suggestionsLoading && <span className="text-xs text-slate-400">Finding matches...</span>}
          </div>

          {suggestions.length > 0 ? (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {suggestions.filter((t) => t.id !== currentTutorId).slice(0, 8).map((tutor) => (
                <div
                  key={tutor.id}
                  className="p-2.5 bg-white border border-slate-200 hover:border-brand-300 rounded-lg flex items-center justify-between gap-3 text-sm transition-colors"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 truncate">
                        {tutor.firstName} {tutor.lastName || tutor.email}
                      </span>
                      {tutor.score > 0 && (
                        <span className="text-[10px] bg-brand-50 text-brand-700 font-semibold px-1.5 py-0.2 rounded border border-brand-200">
                          {tutor.score}% Match
                        </span>
                      )}
                    </div>
                    {tutor.matchReasons && tutor.matchReasons.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {tutor.matchReasons.map((reason: string, rIdx: number) => (
                          <span key={rIdx} className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded">
                            {reason}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="mt-1.5"><TutorComplaints tutorId={tutor.id} /></div>
                    <div className="-ml-1.5 mt-1"><TutorDetailsButton tutorId={tutor.id} name={`${tutor.firstName} ${tutor.lastName}`.trim() || tutor.email} /></div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-brand-600 text-brand-600 hover:bg-brand-50 text-xs shrink-0"
                    isLoading={isLoading}
                    onClick={() => handleAssign(tutor.id)}
                  >
                    {isChange ? 'Choose' : 'Assign'}
                  </Button>
                </div>
              ))}
            </div>
          ) : !suggestionsLoading ? (
            <p className="text-xs text-slate-400 italic bg-slate-50 p-2.5 rounded-lg border border-slate-100">
              No automatic suggestions available for this time slot. Use manual search below.
            </p>
          ) : null}
        </div>

        {/* Manual Search Section */}
        <div className="pt-2 border-t border-slate-100">
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
            Or Search All Tutors
          </label>
          {!selectedTutor ? (
            <div className="relative">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Type name or email to search..."
              />
              {results.length > 0 && (
                <div className="absolute z-20 w-full mt-1 bg-white border border-slate-200 rounded-md shadow-lg max-h-48 overflow-auto">
                  {results.map((tutor) => (
                    <div key={tutor.id} className="flex items-center gap-2 border-b border-slate-50 pr-2 last:border-b-0 hover:bg-slate-50">
                      <button
                        type="button"
                        className="min-w-0 flex-1 px-3 py-2 text-left text-sm focus:bg-slate-50"
                        onClick={() => setSelectedTutor(tutor)}
                      >
                        <div className="font-medium text-slate-900">{tutor.firstName} {tutor.lastName}</div>
                        <div className="truncate text-slate-500 text-xs">{tutor.email}</div>
                      </button>
                      <TutorDetailsButton tutorId={tutor.id} name={`${tutor.firstName} ${tutor.lastName}`.trim() || tutor.email} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-md">
              <div>
                <div className="text-sm font-medium text-slate-900">{selectedTutor.firstName} {selectedTutor.lastName}</div>
                <div className="text-xs text-slate-500">{selectedTutor.email}</div>
                <div className="mt-1.5"><TutorComplaints tutorId={selectedTutor.id} /></div>
              </div>
              <span className="flex-1" />
              <TutorDetailsButton tutorId={selectedTutor.id} name={`${selectedTutor.firstName} ${selectedTutor.lastName}`.trim() || selectedTutor.email} />
              <button
                type="button"
                onClick={() => { setSelectedTutor(null); setSearch(''); }}
                className="text-xs text-red-600 hover:text-red-700 font-medium"
              >
                Change
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="pt-5 flex justify-end gap-3 border-t border-slate-100 mt-4">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          isLoading={isLoading}
          blockedReason={!selectedTutor && 'Choose a tutor first.'}
          onClick={handleSubmit}
        >
          {isChange ? 'Change to selected tutor' : 'Assign Selected Tutor'}
        </Button>
      </div>
    </Modal>
  );
}
