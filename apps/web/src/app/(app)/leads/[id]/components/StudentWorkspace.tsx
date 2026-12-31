"use client";

import * as React from 'react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { agreedLabel } from '@/lib/agreed-hours';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useAuth, usePermissions } from '@/components/providers/AuthProvider';
import { AddEditStudentDialog } from './AddEditStudentDialog';
import { NewChildDemoNote } from './NewChildDemoNote';
import { UnpaidStartNote } from './UnpaidStartNote';
import { AddEditRequirementDialog } from './AddEditRequirementDialog';
import { DeleteStudentDialog } from './DeleteStudentDialog';
import { subjectDemo } from '@/lib/demo/demo-coordinator';
import { fmtClock, fmtIstDateTime } from '@/lib/time';
import { familyAdmission } from '@/lib/leads/family-admission';
import { studentsAfterDeletion } from './student-deletion';
import { deleteRequirementAction } from '../../actions';
import { StudentNotesView } from '@/components/StudentNotesView';
import { plainError } from '@/lib/errors/plain-error';

/** Once a child is with Mentoring the API refuses Sales edits, so only adding a subject or another child is offered. */
export const withMentoring = (student: { enrollmentState?: string | null }) => student.enrollmentState === 'ENROLLED';

export function StudentWorkspace({ lead, onUpdate }: { lead: any, onUpdate: () => void }) {
  const { hasPermission } = usePermissions();
  const { effectiveUser } = useAuth();
  // After the enrolment only Sales (the lead's owner, or whoever sees every lead) may add a subject; the Demo team may not.
  const isSalesHere = hasPermission('lead.read-all') || (!!effectiveUser?.id && lead.assignedToUserId === effectiveUser.id);
  const [editingStudent, setEditingStudent] = React.useState<any>(null);
  const [isStudentDialogOpen, setIsStudentDialogOpen] = React.useState(false);
  
  const [editingRequirement, setEditingRequirement] = React.useState<any>(null);
  const [activeStudentIdForReq, setActiveStudentIdForReq] = React.useState<string | null>(null);
  const [isRequirementDialogOpen, setIsRequirementDialogOpen] = React.useState(false);
  const [studentPendingDelete, setStudentPendingDelete] = React.useState<any>(null);
  const [openActionsFor, setOpenActionsFor] = React.useState<string | null>(null);
  const [students, setStudents] = React.useState<any[]>(lead.students ?? []);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [deletingRequirementId, setDeletingRequirementId] = React.useState<string | null>(null);

  const handleDeleteRequirement = async (req: any) => {
    const label = [req.subject?.name, req.grade?.name].filter(Boolean).join(' - ') || 'this subject';
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return;
    setDeletingRequirementId(req.id);
    setNotice(null);
    try {
      await deleteRequirementAction(req.id, lead.id);
      onUpdate();
    } catch (e: any) {
      setNotice(plainError(e, 'Could not delete requirement.'));
    } finally {
      setDeletingRequirementId(null);
    }
  };

  React.useEffect(() => {
    setStudents(lead.students ?? []);
  }, [lead.students]);

  const openAddStudent = () => {
    setEditingStudent(null);
    setIsStudentDialogOpen(true);
  };

  const openEditStudent = (student: any) => {
    setEditingStudent(student);
    setIsStudentDialogOpen(true);
  };

  const openAddRequirement = (studentId: string) => {
    setEditingRequirement(null);
    setActiveStudentIdForReq(studentId);
    setIsRequirementDialogOpen(true);
  };

  const openEditRequirement = (studentId: string, req: any) => {
    setEditingRequirement(req);
    setActiveStudentIdForReq(studentId);
    setIsRequirementDialogOpen(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-xl font-bold text-slate-900">Students & Requirements</h2>
        <div className="flex gap-2">
          {hasPermission('student.create') && (
            <Button variant={students.length > 0 ? 'outline' : 'primary'} onClick={openAddStudent}>
              {students.length > 0 ? '+ Add Another Student' : 'Add Student'}
            </Button>
          )}
        </div>
      </div>

      {notice && <p className="text-sm text-emerald-700" role="status">{notice}</p>}

      {students.length > 0 ? (
        <div className="grid grid-cols-1 gap-6">
          {students.map((student: any) => (
            <Card key={student.id} className="border-slate-200 shadow-sm">
              <CardHeader className="bg-slate-50/50 border-b border-slate-100 pb-4 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-lg">
                    {student.firstName} {student.lastName}
                  </CardTitle>
                  <p className="text-sm text-slate-500 mt-1">
                    {student.schoolName && <span>School: {student.schoolName} | </span>}
                    {student.currentGrade && <span>Grade: {student.currentGrade}</span>}
                  </p>
                  {(student.classStartTime || student.teachingLanguage) && (
                    <p className="text-sm text-slate-500 mt-1">
                      {student.classStartTime && student.classEndTime && (
                        <span>Class: {fmtClock(student.classStartTime)} – {fmtClock(student.classEndTime)} IST</span>
                      )}
                      {student.classDays?.length > 0 && <span> | {student.classDays.join(', ')}</span>}
                      {student.teachingLanguage && <span> | Language: {student.teachingLanguage}</span>}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {withMentoring(student) && <Badge variant="success">With Mentoring</Badge>}
                  {familyAdmission(lead) && <Badge variant={withMentoring(student) ? 'success' : 'warning'}>{withMentoring(student) ? 'Enrolled' : 'Not enrolled'}</Badge>}
                  {hasPermission('student.update') && !withMentoring(student) && (
                    <Button variant="outline" size="sm" onClick={() => openEditStudent(student)}>Edit Student</Button>
                  )}
                  {hasPermission('student.delete') && !withMentoring(student) && (
                    <div className="relative">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-haspopup="menu"
                        aria-expanded={openActionsFor === student.id}
                        onClick={() => setOpenActionsFor(openActionsFor === student.id ? null : student.id)}
                      >
                        Actions
                      </Button>
                      {openActionsFor === student.id && (
                        <div role="menu" className="absolute right-0 z-10 mt-1 w-44 rounded-md border border-slate-200 bg-white p-1">
                          <button
                            type="button"
                            role="menuitem"
                            className="w-full rounded px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50"
                            onClick={() => {
                              setOpenActionsFor(null);
                              setStudentPendingDelete(student);
                            }}
                          >
                            Delete Student
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="pt-4 space-y-4">
                <NewChildDemoNote lead={lead} student={student} onDone={(message) => { setNotice(message); onUpdate(); }} />
                <UnpaidStartNote lead={lead} student={student} isSales={isSalesHere} onDone={(message) => { setNotice(message); onUpdate(); }} />
                <div className="space-y-2">
                  <h4 className="font-semibold text-slate-800">Concerns, Problems & Expectations</h4>
                  <StudentNotesView notes={student.notes} />
                </div>

                <div className="flex justify-between items-center mb-2">
                  <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">Subjects</h3>
                  <div className="flex gap-2">
                    {hasPermission('requirement.create') && (!student.enrollmentHandover || isSalesHere) && (
                      <Button variant="outline" size="sm" onClick={() => openAddRequirement(student.id)}>Add Subject</Button>
                    )}
                  </div>
                </div>
                
                {student.requirements?.length > 0 ? (
                  <div className="space-y-3">
                    {student.requirements.map((req: any) => {
                      const demo = subjectDemo(student, req.subjectId);
                      return (
                      <div key={req.id} className={`flex justify-between items-center p-3 border rounded-md transition-colors ${req.removedAt ? 'border-slate-200 bg-slate-50 opacity-80' : 'border-slate-100 bg-white hover:border-brand-200'}`} data-removed={req.removedAt ? 'true' : undefined}>
                        <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-3">
                          <Badge variant="info" className="bg-brand-50 text-brand-700 hover:bg-brand-100">{req.subject?.name}</Badge>
                          <Badge variant="default">{req.curriculum?.name}</Badge>
                          <Badge variant="default">{req.grade?.name}</Badge>
                          {req.monthlyHours ? (
                            <Badge variant="default" className="text-slate-600 bg-slate-100">{agreedLabel(req.monthlyHours, req.hoursPeriod)}</Badge>
                          ) : (
                            <Badge variant="warning" className="text-amber-700 bg-amber-50 border border-amber-200">Hours not set</Badge>
                          )}
                          {req.notes && <span className="text-sm text-slate-500 italic ml-2 truncate max-w-xs">{req.notes}</span>}
                          {req.removedAt && (
                            <span className="text-xs text-rose-700" title={req.removedReason ?? undefined}>
                              Removed by the Mentor{req.removedReason ? `: ${req.removedReason}` : ''}
                            </span>
                          )}
                        </div>
                        {demo && (
                          <p className="text-sm text-slate-600" data-testid="subject-demo">
                            Demo: {fmtIstDateTime(demo.at)}
                            {(demo.coordinator || !demo.over) && <>. Demo coordinator: <span className={demo.coordinator ? 'font-medium text-slate-900' : 'text-amber-700'}>{demo.coordinator ?? 'Not assigned yet'}</span></>}
                          </p>
                        )}
                        </div>
                        <div className="flex items-center gap-1">
                          {!req.removedAt && !withMentoring(student) && hasPermission('requirement.update') && (
                            <Button variant="ghost" size="sm" onClick={() => openEditRequirement(student.id, req)}>Edit</Button>
                          )}
                          {!withMentoring(student) && hasPermission('requirement.delete') && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                              disabled={deletingRequirementId === req.id}
                              onClick={() => handleDeleteRequirement(req)}
                            >
                              Delete
                            </Button>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500 italic">No subjects added yet.</p>
                )}

              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="border-dashed border-2 border-slate-200 bg-slate-50/50">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mb-4">
              <span className="text-2xl">🎓</span>
            </div>
            <h3 className="text-lg font-medium text-slate-900 mb-1">No students found</h3>
            {hasPermission('student.create') && (
              <Button onClick={openAddStudent}>Add Student</Button>
            )}
          </CardContent>
        </Card>
      )}

      {studentPendingDelete && (
        <DeleteStudentDialog
          student={studentPendingDelete}
          lead={lead}
          isOpen={!!studentPendingDelete}
          onClose={() => setStudentPendingDelete(null)}
          onDeleted={() => {
            setStudents((current) => studentsAfterDeletion(current, studentPendingDelete.id));
            setNotice('Student deleted.');
            onUpdate();
          }}
        />
      )}

      {isStudentDialogOpen && (
        <AddEditStudentDialog 
          leadId={lead.id} 
          student={editingStudent} 
          isOpen={isStudentDialogOpen} 
          onClose={() => setIsStudentDialogOpen(false)} 
          onSuccess={onUpdate} 
        />
      )}

      {isRequirementDialogOpen && activeStudentIdForReq && (
        <AddEditRequirementDialog 
          student={students.find((s: any) => s.id === activeStudentIdForReq)} 
          requirement={editingRequirement} 
          isOpen={isRequirementDialogOpen} 
          onClose={() => setIsRequirementDialogOpen(false)} 
          onSuccess={() => {
            const s = students.find((x: any) => x.id === activeStudentIdForReq);
            setNotice(s && withMentoring(s) && !editingRequirement ? 'Subject added. The Mentor has been told and will set the schedule and tutor.' : null);
            onUpdate();
          }} 
        />
      )}
    </div>
  );
}
