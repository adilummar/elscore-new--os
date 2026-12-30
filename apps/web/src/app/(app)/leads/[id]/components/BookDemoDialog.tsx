"use client";

import * as React from 'react';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { businessLocalInputToIso, fmtClock, istOfUaeInput } from '@/lib/time';
import { bookDemoAction, saveStudentBundleAction } from '../../actions';
import { getSubjectsAction, getGradesAction, getCurriculaAction } from '@/app/(app)/settings/actions';
import { AddEditRequirementDialog } from './AddEditRequirementDialog';
import { canBookDemoForLead, childrenForDemo, DEMO_BOOKABLE_LEAD_STATUS_TEXT, firstPastStart, isEnrolledChild } from '@/lib/demo/booking-rules';
import { usePermissions } from '@/components/providers/AuthProvider';
import {
  Calendar,
  Clock,
  User,
  ArrowRight,
  Video,
  Plus,
  Trash2,
  AlertCircle,
  BookOpen,
  Check,
  Pencil,
} from 'lucide-react';
import { randomId } from '@/lib/random-id';
import { plainError } from '@/lib/errors/plain-error';
import { showLoadError } from '@/lib/errors/notify';

interface SessionRow {
  subjectId: string;
  requirementId: string;
  startTime: string;
  endTime: string;
  /** Optional own date for this subject's demo; empty means the main demo date. */
  date?: string;
}

interface SubjectOption {
  id: string;
  name: string;
  requirementId?: string;
  isExisting: boolean;
}

/**
 * Builds default non-overlapping session rows from student requirements.
 * Deduplicates requirements by subjectId so only distinct subjects are populated by default.
 * If requirements are empty, returns a single unpopulated session row.
 */
export function buildDefaultSessionRows(requirements: any[] = []): SessionRow[] {
  if (!requirements || requirements.length === 0) {
    return [{ subjectId: '', requirementId: '', startTime: '10:00', endTime: '11:00' }];
  }

  const seenSubjects = new Set<string>();
  const uniqueReqs: any[] = [];
  for (const req of requirements) {
    const sId = req.subjectId || req.subject?.id;
    if (sId && !seenSubjects.has(sId)) {
      seenSubjects.add(sId);
      uniqueReqs.push(req);
    }
  }

  if (uniqueReqs.length === 0) {
    return [{ subjectId: '', requirementId: '', startTime: '10:00', endTime: '11:00' }];
  }

  const baseStartHour = 10;
  return uniqueReqs.map((req, idx) => {
    const startH = Math.min(baseStartHour + idx, 22);
    const endH = Math.min(startH + 1, 23);
    const startStr = `${startH.toString().padStart(2, '0')}:00`;
    const endStr = `${endH.toString().padStart(2, '0')}:00`;

    return {
      subjectId: req.subjectId || req.subject?.id || '',
      requirementId: req.id || '',
      startTime: startStr,
      endTime: endStr,
    };
  });
}

const WEEKDAYS = [
  { value: 'MON', label: 'Mon' },
  { value: 'TUE', label: 'Tue' },
  { value: 'WED', label: 'Wed' },
  { value: 'THU', label: 'Thu' },
  { value: 'FRI', label: 'Fri' },
  { value: 'SAT', label: 'Sat' },
  { value: 'SUN', label: 'Sun' },
];

const LANGUAGE_SUGGESTIONS = ['English', 'Malayalam', 'Hindi', 'Arabic', 'Tamil', 'Urdu'];

export function BookDemoDialog({
  lead,
  isOpen,
  onClose,
  onSuccess,
}: {
  lead: any;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const students: any[] = React.useMemo(() => childrenForDemo<any>(lead), [lead]);
  const hasExistingStudents = students.length > 0;
  const initialStudentId = students.length === 1 ? students[0].id : '';

  // Student selection or inline creation state
  const [studentId, setStudentId] = React.useState(initialStudentId);

  // Regular class schedule, saved on the student when the demo is booked
  const [classStartTime, setClassStartTime] = React.useState('');
  const [classEndTime, setClassEndTime] = React.useState('');
  const [classDays, setClassDays] = React.useState<string[]>([]);
  const [teachingLanguage, setTeachingLanguage] = React.useState('');
  const classTimeInvalid = !!classStartTime && !!classEndTime && classStartTime >= classEndTime;
  const toggleClassDay = (day: string) =>
    setClassDays(prev => (prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]));
  const [newStudentFirstName, setNewStudentFirstName] = React.useState(lead?.firstName || '');
  const [newStudentLastName, setNewStudentLastName] = React.useState(lead?.lastName || '');
  const [newCurriculumId, setNewCurriculumId] = React.useState('');
  const [newGradeId, setNewGradeId] = React.useState('');

  // Reference catalog
  const [subjectsRef, setSubjectsRef] = React.useState<any[]>([]);
  const [gradesRef, setGradesRef] = React.useState<any[]>([]);
  const [curriculaRef, setCurriculaRef] = React.useState<any[]>([]);

  // Schedule & session rows
  const [date, setDate] = React.useState('');
  const [sessionRows, setSessionRows] = React.useState<SessionRow[]>(() => {
    if (initialStudentId) {
      const initialStudent = students.find((s: any) => s.id === initialStudentId);
      if (initialStudent?.requirements?.length > 0) {
        return buildDefaultSessionRows(initialStudent.requirements);
      }
    }
    return [{ subjectId: '', requirementId: '', startTime: '10:00', endTime: '11:00' }];
  });
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const { hasPermission } = usePermissions();
  const mayBookPast = hasPermission('demo.manage_team');
  const [isAddSubjectOpen, setIsAddSubjectOpen] = React.useState(false);

  const lastPopulatedStudentIdRef = React.useRef<string | null>(
    initialStudentId || null,
  );

  React.useEffect(() => {
    if (isOpen) {
      getSubjectsAction()
        .then(res => setSubjectsRef(res?.data || []))
        .catch((e) => showLoadError(e, 'Could not load the subject, grade and curriculum lists.'));
      getGradesAction()
        .then(res => setGradesRef(res?.data || []))
        .catch((e) => showLoadError(e, 'Could not load the subject, grade and curriculum lists.'));
      getCurriculaAction()
        .then(res => setCurriculaRef(res?.data || []))
        .catch((e) => showLoadError(e, 'Could not load the subject, grade and curriculum lists.'));

      const effectiveStudentId = studentId || (students.length === 1 ? students[0].id : '');
      if (!studentId && students.length === 1) {
        setStudentId(students[0].id);
      }
      setNewStudentFirstName(lead?.firstName || '');
      setNewStudentLastName(lead?.lastName || '');

      // Populate sessions if student is selected and not yet populated for this student
      if (effectiveStudentId && lastPopulatedStudentIdRef.current !== effectiveStudentId) {
        const student = students.find((s: any) => s.id === effectiveStudentId);
        if (student) {
          setSessionRows(buildDefaultSessionRows(student.requirements || []));
          lastPopulatedStudentIdRef.current = effectiveStudentId;
        }
      }
    } else {
      lastPopulatedStudentIdRef.current = null;
    }
  }, [isOpen, students, studentId, lead?.firstName, lead?.lastName]);

  const selectedStudent = students.find((s: any) => s.id === studentId);
  // An enrolled child: only the subjects added since, and the class schedule stays with the Mentor.
  const enrolledChild = isEnrolledChild(lead, selectedStudent);

  // Prefill from what is already saved on the student
  React.useEffect(() => {
    if (!isOpen) return;
    setClassStartTime(selectedStudent?.classStartTime || '');
    setClassEndTime(selectedStudent?.classEndTime || '');
    setClassDays(selectedStudent?.classDays || []);
    setTeachingLanguage(selectedStudent?.teachingLanguage || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, selectedStudent?.id]);
  const studentRequirements = React.useMemo(
    () => selectedStudent?.requirements || [],
    [selectedStudent],
  );

  /** Curriculum and grade already on file for a student (student record first, then its subjects). */
  const savedStudyLevel = React.useCallback((s: any) => {
    const reqs: any[] = s?.requirements || [];
    const curriculumId = s?.curriculumId || reqs.find(r => r.curriculumId)?.curriculumId || '';
    const gradeId = s?.gradeId || reqs.find(r => r.gradeId)?.gradeId || '';
    const curriculumName =
      curriculaRef.find((c: any) => c.id === curriculumId)?.name ||
      reqs.find(r => r.curriculumId === curriculumId)?.curriculum?.name ||
      '';
    const gradeName =
      gradesRef.find((g: any) => g.id === gradeId)?.name ||
      reqs.find(r => r.gradeId === gradeId)?.grade?.name ||
      s?.currentGrade ||
      '';
    return { curriculumId, gradeId, curriculumName, gradeName };
  }, [curriculaRef, gradesRef]);

  const savedLevel = savedStudyLevel(selectedStudent);
  const effectiveCurriculumId = savedLevel.curriculumId || newCurriculumId;
  const effectiveGradeId = savedLevel.gradeId || newGradeId;
  // Only ask for curriculum/grade when a student is chosen and nothing is on file yet.
  const needsCurriculum = !!selectedStudent && !savedLevel.curriculumId;
  const needsGrade = !!selectedStudent && !savedLevel.gradeId;

  // A saved class schedule is shown as a summary; the form opens only to change it.
  const hasSavedSchedule =
    !!selectedStudent?.classStartTime && !!selectedStudent?.classEndTime && !!selectedStudent?.teachingLanguage;
  const [editSchedule, setEditSchedule] = React.useState(false);
  React.useEffect(() => {
    setEditSchedule(false);
    setNewCurriculumId('');
    setNewGradeId('');
  }, [selectedStudent?.id]);
  const showScheduleForm = !hasSavedSchedule || editSchedule;

  const handleStudentPick = (newId: string) => {
    setStudentId(newId);
    const newStudent = students.find((s: any) => s.id === newId);
    setSessionRows(buildDefaultSessionRows(newStudent?.requirements || []));
    lastPopulatedStudentIdRef.current = newId;
    setError(null);
  };

  // Build selectable subjects list
  const availableSubjectOptions: SubjectOption[] = React.useMemo(() => {
    if (subjectsRef.length > 0 && !enrolledChild) {
      const options: SubjectOption[] = subjectsRef.map((s: any) => {
        const req = studentRequirements.find((r: any) => r.subjectId === s.id);
        return {
          id: s.id,
          name: s.name,
          requirementId: req?.id,
          isExisting: Boolean(req),
        };
      });

      // Ensure any requirement subject not present in subjectsRef is also included
      for (const req of studentRequirements) {
        const sId = req.subjectId || req.subject?.id;
        if (sId && !options.some(o => o.id === sId)) {
          options.unshift({
            id: sId,
            name: req.subject?.name || 'Subject',
            requirementId: req.id,
            isExisting: true,
          });
        }
      }

      return options;
    }

    return studentRequirements.map((r: any) => ({
      id: r.subjectId || r.subject?.id,
      name: r.subject?.name || 'Subject',
      requirementId: r.id,
      isExisting: true,
    }));
  }, [subjectsRef, studentRequirements, enrolledChild]);

  // Update a specific session row
  const handleSessionChange = (index: number, field: keyof SessionRow, value: string) => {
    setSessionRows(prev => {
      const updated = [...prev];
      const current = { ...updated[index], [field]: value };

      if (field === 'subjectId') {
        const req = studentRequirements.find((r: any) => r.subjectId === value);
        current.requirementId = req ? req.id : '';
      }

      // Auto-set end time when start time is picked and end time is empty or same
      if (field === 'startTime' && value) {
        const [h, m] = value.split(':').map(Number);
        const endH = Math.min(h + 1, 23);
        current.endTime = `${endH.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
      }

      updated[index] = current;
      return updated;
    });
  };

  const addSessionRow = () => {
    const lastSession = sessionRows[sessionRows.length - 1];
    let nextStart = '11:00';
    let nextEnd = '12:00';
    if (lastSession?.endTime) {
      nextStart = lastSession.endTime;
      const [h, m] = nextStart.split(':').map(Number);
      const endH = Math.min(h + 1, 23);
      nextEnd = `${endH.toString().padStart(2, '0')}:${(m || 0).toString().padStart(2, '0')}`;
    }
    setSessionRows(prev => [
      ...prev,
      { subjectId: '', requirementId: '', startTime: nextStart, endTime: nextEnd },
    ]);
  };

  const removeSessionRow = (index: number) => {
    if (sessionRows.length <= 1) return;
    setSessionRows(prev => prev.filter((_, i) => i !== index));
  };

  // Each subject is its own demo and may be on its own date; empty means the main demo date.
  const rowDate = (row: SessionRow) => row.date || date;

  // Validation calculations
  const sessionDurations = sessionRows.map(row => {
    if (!row.startTime || !row.endTime) return 0;
    const refDate = rowDate(row) || '2000-01-01';
    const s = new Date(`${refDate}T${row.startTime}`).getTime();
    const e = new Date(`${refDate}T${row.endTime}`).getTime();
    return Math.round((e - s) / 60000);
  });

  const totalDuration = sessionDurations.reduce((acc, d) => acc + (d > 0 ? d : 0), 0);

  // The same child cannot be in two demos at once: check overlap among rows on the same day.
  let hasOverlap = false;
  let hasInvalidDuration = false;
  for (let i = 0; i < sessionRows.length; i++) {
    const dur = sessionDurations[i];
    if (dur < 15 || dur > 180) {
      hasInvalidDuration = true;
    }
    for (let j = i + 1; j < sessionRows.length; j++) {
      if (
        sessionRows[i].startTime &&
        sessionRows[i].endTime &&
        sessionRows[j].startTime &&
        sessionRows[j].endTime &&
        rowDate(sessionRows[i]) === rowDate(sessionRows[j])
      ) {
        const refDate = rowDate(sessionRows[i]) || '2000-01-01';
        const s1 = new Date(`${refDate}T${sessionRows[i].startTime}`).getTime();
        const e1 = new Date(`${refDate}T${sessionRows[i].endTime}`).getTime();
        const s2 = new Date(`${refDate}T${sessionRows[j].startTime}`).getTime();
        const e2 = new Date(`${refDate}T${sessionRows[j].endTime}`).getTime();
        if (s1 < e2 && s2 < e1) {
          hasOverlap = true;
        }
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!canBookDemoForLead(lead)) {
      setError(`Cannot book demo for a lead with status ${lead?.status || 'UNKNOWN'}. The lead must be ${DEMO_BOOKABLE_LEAD_STATUS_TEXT}.`);
      return;
    }

    if (!enrolledChild && (!classStartTime || !classEndTime)) {
      setError('Please enter the class start and end time.');
      return;
    }
    if (!enrolledChild && classTimeInvalid) {
      setError('Class end time must be after the class start time.');
      return;
    }
    if (!enrolledChild && !teachingLanguage.trim()) {
      setError('Please enter the teaching language.');
      return;
    }

    // Validate student
    if (!hasExistingStudents) {
      if (!newStudentFirstName.trim()) {
        setError('Please enter student first name.');
        return;
      }
      if (!newCurriculumId) {
        setError('Please select a curriculum.');
        return;
      }
      if (!newGradeId) {
        setError('Please select a grade.');
        return;
      }
    } else {
      if (!studentId) {
        setError('Please select a student.');
        return;
      }
      if (!effectiveCurriculumId) {
        setError(`No curriculum is on file for ${selectedStudent?.firstName || 'this student'}. Please pick one.`);
        return;
      }
      if (!effectiveGradeId) {
        setError(`No grade is on file for ${selectedStudent?.firstName || 'this student'}. Please pick one.`);
        return;
      }
    }

    if (!date) {
      setError('Please select a demo date.');
      return;
    }

    for (let i = 0; i < sessionRows.length; i++) {
      if (!sessionRows[i].subjectId) {
        setError(`Please select a subject for Session ${i + 1}.`);
        return;
      }
      if (sessionDurations[i] < 15) {
        setError(`Session ${i + 1} duration must be at least 15 minutes.`);
        return;
      }
      if (sessionDurations[i] > 180) {
        setError(`Session ${i + 1} duration cannot exceed 180 minutes.`);
        return;
      }
    }

    const selectedSubjects = sessionRows.map(r => r.subjectId).filter(Boolean);
    const uniqueSubjects = new Set(selectedSubjects);
    if (uniqueSubjects.size < selectedSubjects.length) {
      setError('Each subject can be listed once. Every subject gets its own demo.');
      return;
    }

    if (hasOverlap) {
      setError('Two subject demos on the same day overlap. The child cannot be in both at once.');
      return;
    }

    if (!mayBookPast) {
      const past = firstPastStart(sessionRows.map((r) => (rowDate(r) && r.startTime ? new Date(businessLocalInputToIso(`${rowDate(r)}T${r.startTime}`)) : null)));
      if (past >= 0) {
        setError(`Session ${past + 1} starts at ${sessionRows[past].startTime} on ${rowDate(sessionRows[past])}, which has already passed. Choose a later time.`);
        return;
      }
    }

    setLoading(true);
    try {
      let targetStudentId = studentId;
      let targetRequirements = studentRequirements;

      const chosenSubjectIds = Array.from(
        new Set(sessionRows.map(r => r.subjectId).filter(Boolean)),
      );

      // Phase 1: Self-healing inline student & requirement provisioning
      if (!targetStudentId) {
        const bundleRes = await saveStudentBundleAction({
          leadId: lead.id,
          firstName: newStudentFirstName.trim(),
          lastName: newStudentLastName.trim() || undefined,
          curriculumId: newCurriculumId,
          gradeId: newGradeId,
          subjectIds: chosenSubjectIds,
        });
        if (!bundleRes.ok) {
          setError(bundleRes.message);
          return;
        }

        const createdStudent = bundleRes.data?.data || bundleRes.data;
        if (!createdStudent?.id) {
          throw new Error('Failed to auto-provision student profile for demo');
        }
        targetStudentId = createdStudent.id;
        setStudentId(createdStudent.id);
        targetRequirements = createdStudent.requirements || [];
      } else {
        const existingSubjectIds = (targetRequirements || []).map((r: any) => r.subjectId);
        const missingSubjects = chosenSubjectIds.filter(id => !existingSubjectIds.includes(id));

        if (missingSubjects.length > 0 || (targetRequirements || []).length === 0) {
          const allSubjectIds = Array.from(new Set([...existingSubjectIds, ...chosenSubjectIds]));
          const bundleRes = await saveStudentBundleAction({
            leadId: lead.id,
            studentId: targetStudentId,
            firstName: selectedStudent?.firstName || newStudentFirstName.trim(),
            lastName: selectedStudent?.lastName || newStudentLastName.trim() || undefined,
            curriculumId: effectiveCurriculumId,
            gradeId: effectiveGradeId,
            subjectIds: allSubjectIds,
          });
          if (!bundleRes.ok) {
            setError(bundleRes.message);
            return;
          }

          const updatedStudent = bundleRes.data?.data || bundleRes.data;
          if (updatedStudent?.requirements) {
            targetRequirements = updatedStudent.requirements;
          }
        }
      }

      // Generate idempotency key
      const idempotencyKey = randomId();

      // Map sessions to requirement IDs
      const sessions = sessionRows.map((row, idx) => {
        let req = targetRequirements.find((r: any) => r.subjectId === row.subjectId);
        if (!req) {
          req = targetRequirements[0];
        }

        // Times are entered in business time (UAE), whatever the computer's own timezone.
        const startIso = new Date(businessLocalInputToIso(`${rowDate(row)}T${row.startTime}`)).toISOString();
        const endIso = new Date(businessLocalInputToIso(`${rowDate(row)}T${row.endTime}`)).toISOString();

        return {
          sessionOrder: idx + 1,
          requirementId: req?.id,
          subjectId: row.subjectId,
          curriculumId: req?.curriculumId || effectiveCurriculumId,
          gradeId: req?.gradeId || effectiveGradeId,
          scheduledStart: startIso,
          scheduledEnd: endIso,
          durationMinutes: sessionDurations[idx],
        };
      });

      const payload = {
        leadId: lead.id,
        studentId: targetStudentId,
        requirementId: sessions[0].requirementId,
        scheduledAt: sessions[0].scheduledStart,
        durationMinutes: totalDuration,
        idempotencyKey,
        sessions,
        ...(enrolledChild
          ? { enrolledStudent: true }
          : {
              classStartTime,
              classEndTime,
              classDays: WEEKDAYS.map(d => d.value).filter(d => classDays.includes(d)),
              teachingLanguage: teachingLanguage.trim(),
            }),
      };

      const booked = await bookDemoAction(payload);
      if (!booked.ok) {
        setError(booked.message);
        return;
      }
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(plainError(err, 'Could not book demo.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg">
      <div className="flex items-start gap-3 mb-5 pb-4 border-b border-slate-100 pr-10">
        <div className="h-10 w-10 shrink-0 bg-brand-50 text-brand-600 rounded-xl flex items-center justify-center">
          <Video className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="text-xl font-bold text-slate-800">Book Demo</h2>
          <p className="text-sm text-slate-500">
            {lead.firstName} {lead.lastName || ''}
            {lead.businessId ? <span className="text-slate-400"> · {lead.businessId}</span> : null}
            {(lead.phone || lead.primaryPhone) ? (
              <span className="text-slate-400">
                {' · '}{lead.phone && lead.countryCode ? `+${lead.countryCode.replace(/^\+/, '')} ` : ''}{lead.phone || lead.primaryPhone}
              </span>
            ) : null}
          </p>
          <p className="text-xs text-slate-400 mt-1">Each subject becomes its own demo. Book one child at a time.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {!canBookDemoForLead(lead) && (
          <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-lg text-sm">
            <AlertCircle className="w-4 h-4 flex-shrink-0 text-amber-600" />
            <span>This lead is currently in <strong>{lead?.status || 'UNKNOWN'}</strong> status. Demos can be booked when the lead is <strong>{DEMO_BOOKABLE_LEAD_STATUS_TEXT}</strong>.</span>
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* SECTION: Student Profile */}
        {!hasExistingStudents ? (
          <div className="space-y-3 bg-brand-50/40 p-4 rounded-xl border border-brand-100">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                <User className="w-4 h-4 text-brand-600" />
                Student Profile Setup
              </h3>
              <span className="text-xs bg-brand-100 text-brand-700 px-2.5 py-0.5 rounded-full font-medium">
                Auto-provisioning
              </span>
            </div>
            <p className="text-xs text-slate-500">
              No registered students found for this lead. Enter student and curriculum details below to auto-provision their profile and link the demo.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1 block">First Name *</label>
                <Input
                  required
                  value={newStudentFirstName}
                  onChange={e => setNewStudentFirstName(e.target.value)}
                  placeholder="e.g. Arjun"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1 block">Last Name</label>
                <Input
                  value={newStudentLastName}
                  onChange={e => setNewStudentLastName(e.target.value)}
                  placeholder="e.g. Kumar"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1 block">Curriculum *</label>
                <Select
                  required
                  value={newCurriculumId}
                  onChange={e => setNewCurriculumId(e.target.value)}
                >
                  <option value="">Select Curriculum...</option>
                  {curriculaRef.map((c: any) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-700 mb-1 block">Grade *</label>
                <Select
                  required
                  value={newGradeId}
                  onChange={e => setNewGradeId(e.target.value)}
                >
                  <option value="">Select Grade...</option>
                  {gradesRef.map((g: any) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </div>
        ) : (
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold text-slate-700 flex items-center gap-2 mb-3">
              <User className="w-4 h-4 text-slate-400" aria-hidden="true" />
              {students.length > 1 ? 'Which child is this demo for?' : 'Student'}
            </legend>
            <div role="radiogroup" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {students.map((s: any) => {
                const level = savedStudyLevel(s);
                const subjectNames: string[] = Array.from(
                  new Set((s.requirements || []).map((r: any) => r.subject?.name).filter(Boolean)),
                );
                const selected = s.id === studentId;
                const initials = `${s.firstName?.[0] || ''}${s.lastName?.[0] || ''}`.toUpperCase() || '?';
                return (
                  <label
                    key={s.id}
                    className={`relative flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-brand-500 focus-within:ring-offset-1 ${
                      selected
                        ? 'border-brand-500 bg-brand-50/60'
                        : 'border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="demo-student"
                      value={s.id}
                      checked={selected}
                      onChange={() => handleStudentPick(s.id)}
                      className="sr-only left-0 top-0"
                    />
                    <span
                      aria-hidden="true"
                      className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-sm font-semibold ${
                        selected ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {selected ? <Check className="w-4 h-4" /> : initials}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-800 truncate">
                        {s.firstName} {s.lastName || ''}
                      </span>
                      <span className="block text-xs text-slate-500 truncate">
                        {[level.gradeName, level.curriculumName].filter(Boolean).join(' · ') || (
                          <span className="text-amber-600">Grade and curriculum not on file</span>
                        )}
                      </span>
                      {subjectNames.length > 0 && (
                        <span className="block text-xs text-slate-400 truncate mt-0.5">
                          {subjectNames.join(', ')}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>

            {(needsCurriculum || needsGrade) && (
              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/60 space-y-3">
                <p className="text-xs text-amber-800">
                  {selectedStudent?.firstName}&apos;s{' '}
                  {needsCurriculum && needsGrade ? 'curriculum and grade are' : needsCurriculum ? 'curriculum is' : 'grade is'}{' '}
                  not on file yet. Pick once; it is saved on the student.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {needsCurriculum && (
                    <div>
                      <label htmlFor="demo-curriculum" className="text-xs font-medium text-slate-700 mb-1 block">Curriculum *</label>
                      <Select
                        id="demo-curriculum"
                        required
                        value={newCurriculumId}
                        onChange={e => setNewCurriculumId(e.target.value)}
                      >
                        <option value="">Select curriculum…</option>
                        {curriculaRef.map((c: any) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </Select>
                    </div>
                  )}
                  {needsGrade && (
                    <div>
                      <label htmlFor="demo-grade" className="text-xs font-medium text-slate-700 mb-1 block">Grade *</label>
                      <Select
                        id="demo-grade"
                        required
                        value={newGradeId}
                        onChange={e => setNewGradeId(e.target.value)}
                      >
                        <option value="">Select grade…</option>
                        {gradesRef.map((g: any) => (
                          <option key={g.id} value={g.id}>{g.name}</option>
                        ))}
                      </Select>
                    </div>
                  )}
                </div>
              </div>
            )}
          </fieldset>
        )}

        {hasExistingStudents && !studentId ? (
          <p className="text-sm text-slate-500 text-center py-6 border border-dashed border-slate-200 rounded-xl">
            Pick a child above to set up subjects and times.
          </p>
        ) : (
        <>
        {/* SECTION: Demo Date */}
        <div className="space-y-2 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
          <label className="text-sm font-semibold text-slate-700 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400" />
            Demo Date *
          </label>
          <p className="text-xs text-slate-500">Used for every subject unless you give a subject its own date below.</p>
          <Input
            type="date"
            required
            value={date}
            onChange={e => setDate(e.target.value)}
            className="w-full sm:w-1/2"
          />
        </div>

        {/* SECTION: Sessions Configuration */}
        <div className="space-y-4 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-slate-400" aria-hidden="true" />
              Subject demos ({sessionRows.length})
            </h3>
            {studentId && (
              <button
                type="button"
                onClick={() => setIsAddSubjectOpen(true)}
                className="text-xs text-brand-600 hover:text-brand-800 font-medium bg-brand-50 hover:bg-brand-100 px-2 py-1 rounded transition-colors"
              >
                + Add New Subject
              </button>
            )}
          </div>

          <div className="space-y-3">
            {sessionRows.map((row, index) => {
              const dur = sessionDurations[index];
              return (
                <div key={index} className="p-3 bg-white rounded-lg border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
                      Subject demo {index + 1}
                    </span>
                    {sessionRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeSessionRow(index)}
                        className="text-red-500 hover:text-red-700 p-1 rounded hover:bg-red-50 transition-colors"
                        title="Remove session"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs font-medium text-slate-600 mb-1 block">Subject *</label>
                      <Select
                        required
                        value={row.subjectId}
                        onChange={e => handleSessionChange(index, 'subjectId', e.target.value)}
                      >
                        <option value="">Select subject…</option>
                        {[
                          { label: 'Subjects on file', items: availableSubjectOptions.filter(o => o.isExisting) },
                          { label: 'Other subjects', items: availableSubjectOptions.filter(o => !o.isExisting) },
                        ]
                          .filter(group => group.items.length > 0)
                          .map(group => (
                            <optgroup key={group.label} label={group.label}>
                              {group.items.map((opt: SubjectOption) => {
                                const isSelectedInOtherRow = sessionRows.some(
                                  (r, i) => i !== index && r.subjectId === opt.id,
                                );
                                return (
                                  <option key={opt.id} value={opt.id} disabled={isSelectedInOtherRow}>
                                    {opt.name}
                                    {isSelectedInOtherRow ? ' (already added)' : ''}
                                  </option>
                                );
                              })}
                            </optgroup>
                          ))}
                      </Select>
                    </div>

                    <div>
                      <label htmlFor={`demo-row-date-${index}`} className="text-xs font-medium text-slate-600 mb-1 block">Date</label>
                      <Input
                        id={`demo-row-date-${index}`}
                        type="date"
                        value={row.date || date}
                        onChange={e => handleSessionChange(index, 'date', e.target.value)}
                        className="w-full"
                      />
                    </div>

                    <div>
                      <label htmlFor={`demo-row-start-${index}`} className="text-xs font-medium text-slate-600 mb-1 block">Start (UAE time) *</label>
                      <Input
                        id={`demo-row-start-${index}`}
                        type="time"
                        required
                        value={row.startTime}
                        onChange={e => handleSessionChange(index, 'startTime', e.target.value)}
                      />
                    </div>

                    <div>
                      <label htmlFor={`demo-row-end-${index}`} className="text-xs font-medium text-slate-600 mb-1 block">End (UAE time) *</label>
                      <Input
                        id={`demo-row-end-${index}`}
                        type="time"
                        required
                        value={row.endTime}
                        onChange={e => handleSessionChange(index, 'endTime', e.target.value)}
                      />
                    </div>
                  </div>

                  {dur > 0 && (
                    <div className={`text-xs flex items-center gap-1.5 ${dur < 15 || dur > 180 ? 'text-red-500' : 'text-slate-500'}`}>
                      <ArrowRight className="w-3 h-3" />
                      <span><strong>{dur} min</strong>, {istOfUaeInput(row.date || date, row.startTime, row.endTime)}</span>
                      {dur < 15 && <span className="text-red-500">(min 15 min)</span>}
                      {dur > 180 && <span className="text-red-500">(max 180 min)</span>}
                    </div>
                  )}
                  {dur <= 0 && row.startTime && row.endTime && (
                    <div className="text-xs text-red-500">End time must be after start time</div>
                  )}
                </div>
              );
            })}
          </div>

          {(!enrolledChild || sessionRows.length < availableSubjectOptions.length) && <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addSessionRow}
            className="w-full flex items-center justify-center gap-1 text-slate-600 border-dashed"
          >
            <Plus className="w-4 h-4" /> Add Another Subject
          </Button>}

          {totalDuration > 0 && (
            <div className="text-sm pt-2 flex items-center justify-between border-t border-slate-200">
              <span className="text-slate-600 font-medium">This books:</span>
              <span className="font-bold text-brand-700">
                {sessionRows.length} {sessionRows.length === 1 ? 'demo' : 'separate demos'}, {totalDuration} minutes in total
              </span>
            </div>
          )}
          {hasOverlap && (
            <div className="text-xs text-red-600 bg-red-50 p-2 rounded border border-red-100">
              Two subject demos on the same day overlap. Please adjust the times or dates.
            </div>
          )}
        </div>

        {!enrolledChild && <div className="space-y-4 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-400" aria-hidden="true" />
              Class Schedule
            </h3>
            {hasSavedSchedule && (
              <button
                type="button"
                onClick={() => setEditSchedule(v => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-800 px-2 py-1 rounded hover:bg-brand-50 transition-colors"
              >
                <Pencil className="w-3 h-3" aria-hidden="true" />
                {editSchedule ? 'Done' : 'Change'}
              </button>
            )}
          </div>
          {!showScheduleForm ? (
            <p className="text-sm text-slate-700">
              {fmtClock(classStartTime)} – {fmtClock(classEndTime)}
              {classDays.length > 0 && (
                <span className="text-slate-500">
                  {' · '}
                  {WEEKDAYS.filter(d => classDays.includes(d.value)).map(d => d.label).join(', ')}
                </span>
              )}
              <span className="text-slate-500"> · {teachingLanguage}</span>
              <span className="block text-xs text-slate-400 mt-0.5">Already saved on the student.</span>
            </p>
          ) : (
          <>
          <p className="text-xs text-slate-500 -mt-2">The regular class timing for this student. It is saved on the student record.</p>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="demo-class-from" className="text-sm font-medium text-slate-700 mb-1.5 block">Class From *</label>
              <Input id="demo-class-from" type="time" required value={classStartTime} onChange={e => setClassStartTime(e.target.value)} />
            </div>
            <div>
              <label htmlFor="demo-class-to" className="text-sm font-medium text-slate-700 mb-1.5 block">Class To *</label>
              <Input id="demo-class-to" type="time" required value={classEndTime} onChange={e => setClassEndTime(e.target.value)} />
            </div>
          </div>
          {classTimeInvalid && (
            <div className="text-sm text-red-500 flex items-center gap-2">
              <ArrowRight className="w-4 h-4" />
              Class end time must be after start time
            </div>
          )}

          <div>
            <label className="text-sm font-medium text-slate-700 mb-1.5 block">Days <span className="text-slate-400 font-normal">(optional)</span></label>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map(day => (
                <button
                  key={day.value}
                  type="button"
                  aria-pressed={classDays.includes(day.value)}
                  onClick={() => toggleClassDay(day.value)}
                  className={`px-3 py-1.5 rounded-md border text-sm font-medium transition-colors ${classDays.includes(day.value) ? 'bg-brand-600 border-brand-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-brand-300'}`}
                >
                  {day.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-sm font-medium text-slate-700 mb-1.5 block">Language *</label>
            <Input
              required
              list="demo-language-options"
              maxLength={50}
              value={teachingLanguage}
              onChange={e => setTeachingLanguage(e.target.value)}
              placeholder="e.g. English"
              className="w-full"
            />
            <datalist id="demo-language-options">
              {LANGUAGE_SUGGESTIONS.map(l => <option key={l} value={l} />)}
            </datalist>
          </div>
          </>
          )}
        </div>}
        </>
        )}

        <div className="sticky bottom-0 z-10 flex justify-end gap-3 pt-4 pb-1 border-t border-slate-100 bg-white dark:bg-slate-900">
          <Button type="button" variant="outline" onClick={onClose} className="w-24">
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={loading}
            blockedReason={
              !canBookDemoForLead(lead) ? 'This lead is closed, so a demo cannot be booked.'
                : hasExistingStudents && !studentId ? 'Choose the student first.'
                  : !date ? 'Choose the demo date.'
                    : hasInvalidDuration || totalDuration <= 0 ? 'Check the start and end times.'
                      : hasOverlap ? 'Two demos are at the same time. Change one.'
                        : !enrolledChild && classTimeInvalid && 'The class end time must be after the start time.'
            }
            className="min-w-36"
          >
            {loading
              ? 'Booking…'
              : sessionRows.length > 1
                ? `Book ${sessionRows.length} Demos`
                : 'Book Demo'}
          </Button>
        </div>
      </form>

      {isAddSubjectOpen && selectedStudent && (
        <AddEditRequirementDialog
          student={selectedStudent}
          isOpen={isAddSubjectOpen}
          onClose={() => setIsAddSubjectOpen(false)}
          onSuccess={() => {
            onSuccess();
            setIsAddSubjectOpen(false);
          }}
        />
      )}
    </Modal>
  );
}
