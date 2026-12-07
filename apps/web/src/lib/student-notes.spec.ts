import { composeStudentNotes, emptyStudentNoteFields, parseStudentNotes } from './student-notes';

describe('student notes', () => {
  it('round-trips every section including the new ones', () => {
    const fields = {
      notes: 'General', studentConcern: 'Scared of maths', parentConcern: 'Low marks',
      studentIssue: 'Skips homework', studentEngagement: 'Quiet', expectation: 'B+ by June',
    };
    expect(parseStudentNotes(composeStudentNotes(fields))).toEqual(fields);
  });

  it('reads notes saved before the new sections existed', () => {
    const old = 'Hello\n--- Parent Concern ---\nMarks\n--- Student Issue ---\nFocus';
    expect(parseStudentNotes(old)).toEqual({ ...emptyStudentNoteFields(), notes: 'Hello', parentConcern: 'Marks', studentIssue: 'Focus' });
  });

  it('returns undefined when everything is empty', () => {
    expect(composeStudentNotes(emptyStudentNoteFields())).toBeUndefined();
  });
});
