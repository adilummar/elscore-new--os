// Student notes are stored as one text field: general notes first, then
// "--- Title ---" sections. Markers are stored data, so existing titles must not change.
export const STUDENT_NOTE_SECTIONS = [
  { key: 'studentConcern', marker: 'Student Concern', label: 'Student Concern', placeholder: "What is the student's own concern?" },
  { key: 'parentConcern', marker: 'Parent Concern', label: 'Parent Concern', placeholder: "What is the parent's main concern?" },
  { key: 'studentIssue', marker: 'Student Issue', label: 'Student Problems', placeholder: 'Any academic or behavioural problems to note?' },
  { key: 'studentEngagement', marker: 'Student Engagement', label: 'Student Engagement', placeholder: 'How engaged is the student? Any observations?' },
  { key: 'expectation', marker: 'Expectation', label: 'Expectation', placeholder: 'What do the student and parent expect from the classes?' },
] as const;

export type StudentNoteKey = (typeof STUDENT_NOTE_SECTIONS)[number]['key'];
export type StudentNoteFields = { notes: string } & Record<StudentNoteKey, string>;

export function emptyStudentNoteFields(): StudentNoteFields {
  return { notes: '', studentConcern: '', parentConcern: '', studentIssue: '', studentEngagement: '', expectation: '' };
}

const SPLIT_RE = new RegExp(`--- (${STUDENT_NOTE_SECTIONS.map((s) => s.marker).join('|')}) ---`);

export function parseStudentNotes(raw?: string | null): StudentNoteFields {
  const out = emptyStudentNoteFields();
  if (!raw) return out;
  const parts = raw.split(SPLIT_RE);
  out.notes = parts[0].trim();
  for (let i = 1; i < parts.length; i += 2) {
    const section = STUDENT_NOTE_SECTIONS.find((s) => s.marker === parts[i]);
    if (section) out[section.key] = (parts[i + 1] || '').trim();
  }
  return out;
}

export function composeStudentNotes(fields: StudentNoteFields): string | undefined {
  const text = [
    fields.notes,
    ...STUDENT_NOTE_SECTIONS.map((s) => (fields[s.key] ? `\n--- ${s.marker} ---\n${fields[s.key]}` : '')),
  ].filter(Boolean).join('').trim();
  return text || undefined;
}
