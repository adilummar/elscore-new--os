"use client";

import { fmtIstDate } from '@/lib/time';
import * as React from 'react';
import { subjectOptions } from '@/lib/leads/subject-options';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { PhoneInput, phoneLengthError } from '@/components/ui/PhoneInput';
import { Alert } from '@/components/ui/Alert';
import { cleanPhone, emailError } from '@/lib/leads/parent-contact';
import { ExtraPhones, ParentEmailField } from './ParentContactFields';
import { createLeadAction } from '../actions';
import { getSubjectsAction, getGradesAction, getCurriculaAction } from '@/app/(app)/settings/actions';
import { useRouter } from 'next/navigation';
import { Plus, Trash, ArrowRight, ArrowLeft, Check, AlertCircle } from 'lucide-react';
import { STUDENT_NOTE_SECTIONS, composeStudentNotes, emptyStudentNoteFields } from '@/lib/student-notes';
import { BulletNoteField } from '@/components/ui/BulletNoteField';
import { plainError } from '@/lib/errors/plain-error';
import { showLoadError } from '@/lib/errors/notify';
import { plainWords } from '@/lib/plain-words';
import { leadStatusLabel } from '@/lib/leads/lead-status';

interface RequirementForm {
  id: string;
  subjectId: string;
  curriculumId: string;
  gradeId: string;
  syllabus: string;
  notes: string;
}

interface StudentForm {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  schoolName: string;
  cityLocation: string;
  notes: string;
  parentConcern: string;
  studentConcern: string;
  studentIssue: string;
  studentEngagement: string;
  expectation: string;
  curriculumId: string;
  gradeId: string;
  subjectIds: string[];
}

export function CreateLeadDialog({ isOpen, onClose, onSuccess }: { isOpen: boolean; onClose: () => void; onSuccess: () => void }) {
  const router = useRouter();
  const [step, setStep] = React.useState(1);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [validationErrors, setValidationErrors] = React.useState<Record<string, string>>({});
  const [warning, setWarning] = React.useState<any>(null);
  const [duplicateWarningData, setDuplicateWarningData] = React.useState<any>(null);
  const [successData, setSuccessData] = React.useState<any>(null);

  // Reference Data
  const [subjects, setSubjects] = React.useState<any[]>([]);
  const [grades, setGrades] = React.useState<any[]>([]);
  const [curricula, setCurricula] = React.useState<any[]>([]);

  React.useEffect(() => {
    if (isOpen) {
      getSubjectsAction().then(res => setSubjects(res.data || [])).catch((e) => showLoadError(e, 'Could not load the subject, grade and curriculum lists.'));
      getGradesAction().then(res => setGrades(res.data || [])).catch((e) => showLoadError(e, 'Could not load the subject, grade and curriculum lists.'));
      getCurriculaAction().then(res => setCurricula(res.data || [])).catch((e) => showLoadError(e, 'Could not load the subject, grade and curriculum lists.'));
    }
  }, [isOpen]);

  // Form State
  const [parent, setParent] = React.useState({
    firstName: '',
    lastName: '',
    primaryPhone: '',
    altPhone1: '',
    altPhone2: '',
    whatsappNumber: '',
    email: '',
    source: 'META_FACEBOOK',
  });

  const [students, setStudents] = React.useState<StudentForm[]>([]);

  const handleClose = () => {
    // UX Safety Check
    if (!successData && (parent.primaryPhone || students.length > 0)) {
      if (!window.confirm("Close without saving? What you typed will be lost.")) {
        return;
      }
    }
    resetForm();
    onClose();
  };

  const resetForm = () => {
    setStep(1);
    setParent({ firstName: '', lastName: '', primaryPhone: '', altPhone1: '', altPhone2: '', whatsappNumber: '', email: '', source: 'META_FACEBOOK' });
    setStudents([]);
    setError(null);
    setWarning(null);
    setSuccessData(null);
    setValidationErrors({});
  };

  // Student Actions
  const addStudent = () => {
    setStudents([...students, {
      id: Math.random().toString(36).substring(2, 11),
      firstName: '',
      lastName: '',
      dateOfBirth: '',
      gender: '',
      schoolName: '',
      cityLocation: '',
      ...emptyStudentNoteFields(),
      curriculumId: '',
      gradeId: '',
      subjectIds: []
    }]);
  };

  const removeStudent = (id: string) => {
    if (window.confirm("Remove this student from the form?")) {
      setStudents(students.filter(s => s.id !== id));
    }
  };

  const updateStudent = (id: string, field: keyof StudentForm, value: any) => {
    setStudents(students.map(s => s.id === id ? { ...s, [field]: value } : s));
  };

  // Subject Actions
  const addSubject = (studentId: string) => {
    setStudents(students.map(s => {
      if (s.id === studentId) {
        return { ...s, subjectIds: [...s.subjectIds, ''] };
      }
      return s;
    }));
  };

  const removeSubject = (studentId: string, index: number) => {
    setStudents(students.map(s => {
      if (s.id === studentId) {
        const newSubjects = [...s.subjectIds];
        newSubjects.splice(index, 1);
        return { ...s, subjectIds: newSubjects };
      }
      return s;
    }));
  };

  const updateSubject = (studentId: string, index: number, value: string) => {
    setStudents(students.map(s => {
      if (s.id === studentId) {
        const newSubjects = [...s.subjectIds];
        newSubjects[index] = value;
        return { ...s, subjectIds: newSubjects };
      }
      return s;
    }));
  };

  // Validation
  const validateStep1 = () => {
    const errs: Record<string, string> = {};
    const phoneStripped = parent.primaryPhone.replace(/^\+\d{1,4}$/, '');
    if (!parent.primaryPhone || !phoneStripped) {
      errs['parent.primaryPhone'] = 'Enter the phone number.';
    }
    // The box itself says what is wrong with a part number; this keeps the form on step 1.
    if ([parent.primaryPhone, parent.whatsappNumber, parent.altPhone1, parent.altPhone2].some(phoneLengthError)) {
      errs['parent.phones'] = 'Complete the phone number first';
    }
    const badEmail = emailError(parent.email);
    if (badEmail) errs['parent.email'] = badEmail;
    if (!parent.source) errs['parent.source'] = 'Choose where the lead came from.';
    
    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateStep2 = () => {
    const errs: Record<string, string> = {};
    students.forEach((student, sIdx) => {
      if (!student.firstName) errs[`student.${student.id}.firstName`] = 'Enter the first name.';
      
      // Ensure if they select subjects, they MUST provide curriculum and grade.
      // If no subjects, they are optional, but we can enforce it if they intend to add requirements.
      if (student.subjectIds.length > 0) {
        if (!student.curriculumId) errs[`student.${student.id}.curriculumId`] = 'Choose the curriculum.';
        if (!student.gradeId) errs[`student.${student.id}.gradeId`] = 'Choose the grade.';
      }

      student.subjectIds.forEach((sub, rIdx) => {
        if (!sub) errs[`student.${student.id}.subject.${rIdx}`] = 'Choose a subject.';
      });
    });
    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleNext = () => {
    if (step === 1 && validateStep1()) setStep(2);
    else if (step === 2 && validateStep2()) setStep(3);
  };

  // Submission
  const handleSubmit = async (continueAnyway: boolean = false) => {
    if (!validateStep1() || !validateStep2()) {
      setError("Some details are missing or wrong. Check the fields marked in red.");
      return;
    }

    setLoading(true);
    setError(null);
    
    // Prepare payload
    const payload = {
      ...parent,
      whatsappNumber: cleanPhone(parent.whatsappNumber) || undefined,
      altPhone1: cleanPhone(parent.altPhone1) || cleanPhone(parent.altPhone2) || undefined,
      altPhone2: cleanPhone(parent.altPhone1) ? cleanPhone(parent.altPhone2) || undefined : undefined,
      email: parent.email.trim() || undefined,
      continueAnyway,
      students: students.map(s => ({
        firstName: s.firstName,
        lastName: s.lastName || undefined,
        dateOfBirth: s.dateOfBirth ? new Date(s.dateOfBirth).toISOString() : undefined,
        gender: s.gender || undefined,
        schoolName: s.schoolName || undefined,
        cityLocation: s.cityLocation || undefined,
        notes: composeStudentNotes(s),
        curriculumId: s.curriculumId || undefined,
        gradeId: s.gradeId || undefined,
        requirements: s.subjectIds.map(subjectId => ({
          subjectId,
          curriculumId: s.curriculumId,
          gradeId: s.gradeId
        }))
      }))
    };

    try {
      const res = await createLeadAction(payload);
      
      if (res.error) {
        throw new Error(res.message || 'Check the details and try again.');
      }

      if (res.duplicateFound) {
        setDuplicateWarningData(res.warnings[0]);
        setLoading(false);
        return;
      }

      if (res.warnings && res.warnings.length > 0) {
        setWarning(res.warnings[0]);
      }
      
      setDuplicateWarningData(null);
      setSuccessData(res.lead || res.data?.lead || res.data);
      setStep(4);
      onSuccess();
    } catch (err: any) {
      setError(plainError(err, 'Could not save the lead.'));
    } finally {
      setLoading(false);
    }
  };

  // Rendering components
  const renderStep1 = () => (
    <div className="space-y-4 animate-in fade-in">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1">
          <label className="text-sm font-medium">First Name</label>
          <Input value={parent.firstName} onChange={e => setParent({...parent, firstName: e.target.value})} placeholder="Parent First Name" />
        </div>
        <div className="space-y-1">
          <label className="text-sm font-medium">Last Name</label>
          <Input value={parent.lastName} onChange={e => setParent({...parent, lastName: e.target.value})} placeholder="Parent Last Name" />
        </div>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1">
          <PhoneInput
            label="Primary Phone"
            required
            value={parent.primaryPhone}
            onChange={v => {
              setParent({ ...parent, primaryPhone: v });
              setValidationErrors(({ 'parent.primaryPhone': _fixed, ...rest }) => rest);
            }}
            error={validationErrors['parent.primaryPhone']}
          />
        </div>
        <div className="space-y-1">
          <PhoneInput
            label="WhatsApp Number"
            value={parent.whatsappNumber}
            onChange={v => setParent({ ...parent, whatsappNumber: v })}
          />
        </div>
      </div>

      <ExtraPhones
        phone1={parent.altPhone1}
        phone2={parent.altPhone2}
        onChange={(altPhone1, altPhone2) => setParent({ ...parent, altPhone1, altPhone2 })}
      />

      <ParentEmailField value={parent.email} onChange={email => setParent({ ...parent, email })} error={validationErrors['parent.email']} />

      <div className="space-y-1">
        <label className="text-sm font-medium">Lead Source <span className="text-red-500">*</span></label>
        <Select value={parent.source} onChange={e => setParent({...parent, source: e.target.value})}>
          <option value="META_FACEBOOK">Facebook</option>
          <option value="INSTAGRAM">Instagram</option>
          <option value="GOOGLE">Google</option>
          <option value="WEBSITE">Website</option>
          <option value="REFERRAL">Referral</option>
          <option value="DIRECT">Direct</option>
          <option value="OTHER">Other</option>
        </Select>
      </div>
    </div>
  );

  const renderStep2 = () => (
    <div className="space-y-6 animate-in fade-in max-h-[60vh] overflow-y-auto pr-2">
      {students.length === 0 ? (
        <div className="text-center p-8 border-2 border-dashed border-gray-200 rounded-lg">
          <p className="text-gray-500 mb-4">No students added yet.</p>
          <Button onClick={addStudent} variant="outline"><Plus className="w-4 h-4 mr-2" /> Add Student</Button>
        </div>
      ) : (
        <div className="space-y-6">
          {students.map((student, sIdx) => (
            <div key={student.id} className="p-4 border rounded-lg bg-gray-50 relative">
              <div className="absolute top-4 right-4">
                <Button variant="ghost" size="sm" onClick={() => removeStudent(student.id)} className="text-red-500 hover:text-red-700 hover:bg-red-50 px-2">
                  <Trash className="w-4 h-4" />
                </Button>
              </div>
              
              <h3 className="font-bold text-md mb-4 flex items-center">
                <div className="w-6 h-6 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center text-xs mr-2">{sIdx + 1}</div>
                Student Details
              </h3>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium">First Name <span className="text-red-500">*</span></label>
                  <Input value={student.firstName} onChange={e => updateStudent(student.id, 'firstName', e.target.value)} />
                  {validationErrors[`student.${student.id}.firstName`] && <p className="text-xs text-red-500">{validationErrors[`student.${student.id}.firstName`]}</p>}
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Last Name</label>
                  <Input value={student.lastName} onChange={e => updateStudent(student.id, 'lastName', e.target.value)} />
                </div>
                
                <div className="space-y-1">
                  <label className="text-xs font-medium">Curriculum <span className="text-red-500">*</span></label>
                  <Select value={student.curriculumId} onChange={e => updateStudent(student.id, 'curriculumId', e.target.value)}>
                    <option value="">Select Curriculum...</option>
                    {curricula.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                  {validationErrors[`student.${student.id}.curriculumId`] && <p className="text-xs text-red-500">{validationErrors[`student.${student.id}.curriculumId`]}</p>}
                </div>
                
                <div className="space-y-1">
                  <label className="text-xs font-medium">Target Grade <span className="text-red-500">*</span></label>
                  <Select value={student.gradeId} onChange={e => updateStudent(student.id, 'gradeId', e.target.value)}>
                    <option value="">Select Grade...</option>
                    {grades.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </Select>
                  {validationErrors[`student.${student.id}.gradeId`] && <p className="text-xs text-red-500">{validationErrors[`student.${student.id}.gradeId`]}</p>}
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium">School</label>
                  <Input placeholder="School Name" value={student.schoolName} onChange={e => updateStudent(student.id, 'schoolName', e.target.value)} />
                </div>
                
                <div className="space-y-1">
                  <label className="text-xs font-medium">Date of Birth</label>
                  <Input type="date" value={student.dateOfBirth} onChange={e => updateStudent(student.id, 'dateOfBirth', e.target.value)} />
                </div>
              </div>

              {/* Subjects Section */}
              <div className="mt-6 pt-4 border-t border-gray-200">
                <h4 className="font-semibold text-sm mb-3 flex items-center justify-between">
                  Subjects
                  <Button type="button" size="sm" variant="outline" onClick={() => addSubject(student.id)} className="h-7 text-xs px-2">
                    <Plus className="w-3 h-3 mr-1" /> Add Subject
                  </Button>
                </h4>
                
                {student.subjectIds.length === 0 ? (
                  <p className="text-xs text-gray-500 italic">No subjects added for this student.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {student.subjectIds.map((sub, rIdx) => (
                      <div key={rIdx} className="flex items-center gap-1 bg-white border border-gray-300 rounded px-2 py-1 relative">
                        <Select className="text-sm h-7 min-w-[120px] border-none shadow-none focus:ring-0 p-0 pr-6" value={sub} onChange={e => updateSubject(student.id, rIdx, e.target.value)}>
                          <option value="">Select...</option>
                          {subjectOptions(subjects, student.subjectIds, sub).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </Select>
                        <Button type="button" variant="ghost" size="sm" onClick={() => removeSubject(student.id, rIdx)} className="h-5 w-5 p-0 text-gray-400 hover:text-red-500">
                          <Trash className="w-3 h-3" />
                        </Button>
                        {validationErrors[`student.${student.id}.subject.${rIdx}`] && (
                          <div className="absolute -bottom-4 left-0 text-[10px] text-red-500 whitespace-nowrap">Required</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Notes Section */}
              <div className="mt-6 pt-4 border-t border-gray-200 space-y-4">
                <h4 className="font-semibold text-sm text-slate-700">Notes & Observations</h4>
                <BulletNoteField
                  label="General Notes"
                  placeholder="Any general notes about the student..."
                  value={student.notes}
                  onChange={v => updateStudent(student.id, 'notes', v)}
                />
                {STUDENT_NOTE_SECTIONS.map(section => (
                  <BulletNoteField
                    key={section.key}
                    label={section.label}
                    placeholder={section.placeholder}
                    value={student[section.key]}
                    onChange={v => updateStudent(student.id, section.key, v)}
                  />
                ))}
              </div>
            </div>
          ))}
          <Button type="button" onClick={addStudent} variant="outline" className="w-full border-dashed"><Plus className="w-4 h-4 mr-2" /> Add Another Student</Button>
        </div>
      )}
    </div>
  );

  const renderStep3 = () => (
    <div className="space-y-6 animate-in fade-in max-h-[60vh] overflow-y-auto">
      <div className="bg-gray-50 p-4 rounded-lg border">
        <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-3">Parent / Lead Details</h3>
        <div className="grid grid-cols-2 gap-y-2 text-sm">
          <div className="text-gray-500">Name</div>
          <div className="font-medium">{parent.firstName} {parent.lastName}</div>
          <div className="text-gray-500">Primary Phone</div>
          <div className="font-medium">{parent.primaryPhone}</div>
          {parent.email.trim() && (
            <>
              <div className="text-gray-500">Email</div>
              <div className="font-medium break-all">{parent.email.trim()}</div>
            </>
          )}
          <div className="text-gray-500">Source</div>
          <div className="font-medium">{plainWords(parent.source)}</div>
        </div>
      </div>

      <div className="space-y-4">
        <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider">Students & Requirements</h3>
        {students.length === 0 ? (
          <p className="text-sm italic text-gray-500">No students added.</p>
        ) : (
          students.map((student, sIdx) => {
            const cur = curricula.find(c => c.id === student.curriculumId)?.name || 'Unknown Curriculum';
            const grd = grades.find(g => g.id === student.gradeId)?.name || 'Unknown Grade';
            return (
            <div key={student.id} className="border-l-4 border-brand-500 pl-4 py-2">
              <div className="font-bold">{student.firstName} {student.lastName}</div>
              <div className="text-xs text-gray-500 mb-2">{student.schoolName} • {cur} • {grd}</div>
              
              {student.subjectIds.length > 0 ? (
                <ul className="space-y-1 mt-2">
                  {student.subjectIds.map((subId, rIdx) => {
                    const sub = subjects.find(s => s.id === subId)?.name;
                    return (
                      <li key={rIdx} className="text-sm flex items-center before:content-[''] before:w-1 before:h-1 before:bg-gray-400 before:rounded-full before:mr-2">
                        {sub || 'Unknown Subject'}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="text-xs italic text-gray-400 mt-1">No subjects</div>
              )}
            </div>
            )
          })
        )}
      </div>
      
      {error && <Alert variant="error" className="mt-4">{error}</Alert>}
    </div>
  );

  const renderStep4 = () => {
    if (!successData) return null;
    return (
      <div className="text-center py-8 space-y-4 animate-in zoom-in-95">
        <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4">
          <Check className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900">Lead Created Successfully</h2>
        <p className="text-gray-500 text-lg font-mono">{successData.businessId}</p>
        
        {warning && (
            <Alert variant="info" className="text-left mt-4 inline-block max-w-md mx-auto">
              <AlertCircle className="w-4 h-4 mr-2 inline" />
              Duplicate was detected, but Lead was created successfully.
              {warning.existingLead && (
                <div className="mt-2 text-sm font-medium">
                  <a href={`/leads/${warning.existingLead.id}`} className="text-brand-600 hover:underline">
                    View Existing Lead ({warning.existingLead.firstName} {warning.existingLead.lastName}) &rarr;
                  </a>
                </div>
              )}
            </Alert>
          )}

        <div className="bg-gray-50 rounded-lg p-4 inline-block text-left mt-6 min-w-[250px]">
          <div className="grid grid-cols-2 gap-x-8 gap-y-2 text-sm">
            <span className="text-gray-500">Parent</span>
            <span className="font-medium">{successData.firstName} {successData.lastName}</span>
            
            <span className="text-gray-500">Students</span>
            <span className="font-medium">{students.length}</span>
            
            <span className="text-gray-500">Subjects</span>
            <span className="font-medium">{students.reduce((acc, s) => acc + s.subjectIds.length, 0)}</span>
            
            <span className="text-gray-500">{warning?.goesTo ? 'Owner' : 'Owner ID'}</span>
            <span className="font-medium">{warning?.goesTo || successData.assignedToUserId || 'Unassigned'}</span>
          </div>
        </div>

        <div className="pt-6">
          <Button onClick={() => { onClose(); router.push(`/leads/${successData.id}`); }} className="w-full max-w-xs">
            View Lead
          </Button>
        </div>
      </div>
    );
  };

  const renderDuplicateWarning = () => {
    if (!duplicateWarningData) return null;
    return (
      <div className="space-y-6 animate-in fade-in">
        <Alert variant="error" className="border-l-4">
          <AlertCircle className="w-5 h-5 mr-2 inline" />
          <strong>Existing Lead Found</strong>
          <p className="mt-1 text-sm">{duplicateWarningData.message}</p>
        </Alert>

        <div className="space-y-4 max-h-[40vh] overflow-y-auto">
          {duplicateWarningData.existingLeads?.map((lead: any, idx: number) => (
            <div key={idx} className="bg-orange-50 border border-orange-200 p-4 rounded-lg">
              {lead.hasAccess ? (
                <>
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h4 className="font-bold text-orange-900">{lead.firstName} {lead.lastName}</h4>
                      <p className="text-xs font-mono text-orange-700">{lead.businessId}</p>
                    </div>
                    <span className="bg-orange-200 text-orange-800 text-xs px-2 py-1 rounded font-medium">{leadStatusLabel(lead.status)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm text-orange-800 mt-2">
                    <div><span className="font-medium text-orange-900">Phone:</span> {lead.primaryPhone}</div>
                    <div><span className="font-medium text-orange-900">Owner:</span> {lead.ownerName}</div>
                    <div><span className="font-medium text-orange-900">Created:</span> {fmtIstDate(lead.createdAt)}</div>
                  </div>
                </>
              ) : (
                <div className="text-sm text-orange-800">
                  <p className="font-bold">An existing Lead with this phone number was found.</p>
                  <p className="text-xs mt-1">You do not have permission to view the details of this lead.</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <p className="text-sm text-gray-600 mt-4 font-medium">
          {duplicateWarningData.goesTo
            ? `The new lead will go to ${duplicateWarningData.goesTo}, who already has this family.`
            : 'This may be an existing client. Are you sure you want to create a new lead?'}
        </p>
      </div>
    );
  };

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size={step === 4 ? "md" : "xl"}>
      <div className="flex flex-col h-full">
        {step < 4 && !duplicateWarningData && (
          <div className="mb-6">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xl font-bold">Create New Lead</h2>
              <div className="text-sm font-medium text-gray-500 mr-10">Step {step} of 3</div>
            </div>
            <div className="w-full bg-gray-200 h-2 rounded-full overflow-hidden">
              <div className="bg-brand-500 h-full transition-all duration-300" style={{ width: `${(step / 3) * 100}%` }}></div>
            </div>
          </div>
        )}

        {duplicateWarningData && (
          <div className="mb-6">
            <h2 className="text-xl font-bold text-orange-600">Duplicate Warning</h2>
          </div>
        )}

        <div className="flex-1">
          {duplicateWarningData ? (
            renderDuplicateWarning()
          ) : (
            <>
              {step === 1 && renderStep1()}
              {step === 2 && renderStep2()}
              {step === 3 && renderStep3()}
              {step === 4 && renderStep4()}
            </>
          )}
        </div>

        {step < 4 && (
          <div className="mt-8 pt-4 border-t flex justify-between items-center">
            {duplicateWarningData ? (
              <>
                <Button variant="outline" onClick={() => setDuplicateWarningData(null)}>
                  Cancel
                </Button>
                <Button onClick={() => handleSubmit(true)} disabled={loading} className="bg-orange-500 hover:bg-orange-600">
                  {loading ? 'Creating...' : 'Continue Anyway'}
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={step === 1 ? handleClose : () => setStep(step - 1)}>
                  {step === 1 ? 'Cancel' : <><ArrowLeft className="w-4 h-4 mr-2" /> Back</>}
                </Button>
                
                {step < 3 ? (
                  <Button onClick={handleNext}>
                    Next <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                ) : (
                  <Button onClick={() => handleSubmit(false)} disabled={loading} className="bg-green-600 hover:bg-green-700">
                    {loading ? 'Creating...' : <><Check className="w-4 h-4 mr-2" /> Submit Lead</>}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
