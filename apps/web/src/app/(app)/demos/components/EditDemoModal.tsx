'use client';

import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { editDemo } from '../actions';
import { getLeadAction } from '../../leads/actions';
import { User, Edit } from 'lucide-react';

interface EditDemoModalProps {
  isOpen: boolean;
  onClose: () => void;
  demo: any;
  onSuccess: () => void;
  lead?: any; // To get the list of students/requirements
}

export function EditDemoModal({ isOpen, onClose, demo, onSuccess, lead }: EditDemoModalProps) {
  const [isLoading, setIsLoading] = React.useState(false);
  const [studentId, setStudentId] = React.useState('');
  const [requirementId, setRequirementId] = React.useState('');
  const [fetchedLead, setFetchedLead] = React.useState<any>(null);
  const [isLoadingLead, setIsLoadingLead] = React.useState(false);
  const [error, setError] = React.useState('');
  // The demo pages pass only the lead's id. The students and subjects then come from the lead itself.
  const hasStudents = Array.isArray(lead?.students);
  const leadId = hasStudents ? undefined : lead?.id || demo?.student?.lead?.id || demo?.student?.leadId;

  React.useEffect(() => {
    if (demo && isOpen) {
      setStudentId(demo.studentId || demo.student?.id || '');
      setRequirementId(demo.requirementId || '');
      setError('');
    }
  }, [demo, isOpen]);

  React.useEffect(() => {
    if (!isOpen || !leadId) return;
    let current = true;
    setIsLoadingLead(true);
    getLeadAction(leadId)
      .then((res) => { if (current) setFetchedLead(res); })
      .catch(() => { if (current) setError('The students could not be loaded. Close this and try again.'); })
      .finally(() => { if (current) setIsLoadingLead(false); });
    return () => { current = false; };
  }, [isOpen, leadId]);

  const actualLead = hasStudents ? lead : fetchedLead;
  const students = actualLead?.students || [];
  const selectedStudent = students.find((s: any) => s.id === studentId) || demo?.student;
  const requirements = (selectedStudent?.requirements || []).filter((r: any) => !r.removedAt || r.id === demo?.requirementId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    setIsLoading(true);
    setError('');
    try {
      const result = await editDemo(demo.id, { studentId, requirementId });
      if (result.ok) onSuccess();
      else setError(result.message);
    } catch {
      setError('The demo could not be saved. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose}>
      <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-100 mt-2">
        <div className="h-10 w-10 bg-brand-50 text-brand-600 rounded-xl flex items-center justify-center">
          <Edit className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-800">Edit Demo Details</h2>
          <p className="text-sm text-slate-500">Update student and subject</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-4 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
          <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-2">
            <User className="w-4 h-4 text-slate-400" />
            Student Details
          </h3>
          
          <div className="grid gap-4">
            <div>
              <label htmlFor="edit-demo-student" className="text-sm font-medium text-slate-700 mb-1.5 block">Student *</label>
              <Select 
                id="edit-demo-student"
                disabled={isLoadingLead}
                required 
                value={studentId} 
                onChange={(e) => {
                  setStudentId(e.target.value);
                  setRequirementId('');
                }}
              >
                <option value="">{isLoadingLead ? 'Loading...' : 'Select Student...'}</option>
                {students.map((s: any) => (
                  <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>
                ))}
              </Select>
            </div>
            
            <div>
              <label htmlFor="edit-demo-subject" className="text-sm font-medium text-slate-700 mb-1.5 block">Subject *</label>
              <Select 
                id="edit-demo-subject"
                required 
                value={requirementId} 
                onChange={(e) => setRequirementId(e.target.value)} 
                disabled={!studentId || isLoadingLead}
              >
                <option value="">{isLoadingLead ? 'Loading...' : 'Select Subject...'}</option>
                {requirements.map((r: any) => (
                  <option key={r.id} value={r.id}>{r.subject?.name}</option>
                ))}
              </Select>
            </div>
          </div>
        </div>

        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
          <Button type="button" variant="outline" onClick={onClose} className="w-24">
            Cancel
          </Button>
          <Button 
            type="submit" 
            isLoading={isLoading}
            disabled={isLoadingLead}
            blockedReason={
              isLoadingLead ? null
                : !studentId || !requirementId ? 'Choose the student and subject.'
                  : studentId === demo?.studentId && requirementId === demo?.requirementId && 'Nothing is changed yet.'
            }
            className="w-32"
          >
            {isLoading ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
