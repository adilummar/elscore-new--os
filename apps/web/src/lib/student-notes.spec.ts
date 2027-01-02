import { readFileSync } from 'fs';
import { join } from 'path';

import { STUDENT_NOTE_SECTIONS, composeStudentNotes, emptyStudentNoteFields, parseStudentNotes } from './student-notes';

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

  it('uses the titles the API reads for the Mentor learning profile', () => {
    const api = readFileSync(join(__dirname, '../../../api/src/modules/mentoring/sales-student-notes.ts'), 'utf8');
    const titles = /const TITLES = \[([^\]]+)\]/.exec(api)?.[1].match(/'([^']+)'/g)?.map((t) => t.slice(1, -1));
    expect(titles).toEqual(STUDENT_NOTE_SECTIONS.map((x) => x.marker));
  });
});
