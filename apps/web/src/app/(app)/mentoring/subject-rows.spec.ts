import { initialEditorValue, validateEditorValue } from './handover-editing';
import { EditableFieldMeta } from './handover-presentation';
import { isExtraRow, isMissingSubjects, withSubjectRows } from './subject-rows';

const MARKS: EditableFieldMeta = {
  key: 'academic.previousPerformance', type: 'ROWS', options: null, maxLength: null, minDate: null, maxDate: null,
  columns: [{ key: 'subject', label: 'Subject', type: 'text', required: true }, { key: 'marks', label: 'Marks / grade', type: 'text', required: true }, { key: 'term', label: 'Examination or term', type: 'text', required: false }],
};
const SUBJECTS = ['Mathematics', 'Physics'];
const start = (stored: unknown, subjects = SUBJECTS) => withSubjectRows(initialEditorValue(MARKS, stored), subjects) as Array<Record<string, string>>;

describe('one fixed row for each subject', () => {
  it('a new list starts with every subject and nothing else', () => {
    expect(start(null)).toEqual([{ subject: 'Mathematics', marks: '', term: '' }, { subject: 'Physics', marks: '', term: '' }]);
    expect(start(null, [])).toEqual([]);
  });

  it('keeps saved marks under their subject, in the order of the subject list, and adds the missing subject', () => {
    expect(start([{ subject: ' physics', marks: '70%' }])).toEqual([{ subject: 'Mathematics', marks: '', term: '' }, { subject: 'Physics', marks: '70%', term: '' }]);
  });

  it('never drops marks already typed: a second exam, and a subject no longer taken, stay and can be removed', () => {
    const rows = start([{ subject: 'Mathematics', marks: '70%', term: 'Term 1' }, { subject: 'Mathematics', marks: '80%', term: 'Term 2' }, { subject: 'Latin', marks: 'B' }]);
    expect(rows.map((r) => [r.subject, r.marks])).toEqual([['Mathematics', '70%'], ['Mathematics', '80%'], ['Physics', ''], ['Latin', 'B']]);
    expect(rows.map((_, i) => isExtraRow(rows, i, SUBJECTS))).toEqual([false, true, false, true]);
  });

  it('a subject removed from the student takes its empty row with it', () => {
    expect(withSubjectRows(start(null), ['Physics'])).toEqual([{ subject: 'Physics', marks: '', term: '' }]);
  });

  it('every subject must be filled in, and the message names the subject', () => {
    expect(validateEditorValue(MARKS, [{ subject: 'Mathematics', marks: '80%' }, { subject: 'Physics', marks: '' }])).toEqual({ ok: false, message: 'Physics: Marks / grade is required' });
    expect(isMissingSubjects(MARKS, [{ subject: 'Mathematics', marks: '80%' }], SUBJECTS)).toBe(true);
    expect(isMissingSubjects(MARKS, [{ subject: 'Mathematics', marks: '80%' }, { subject: 'Physics', marks: 'A' }], SUBJECTS)).toBe(false);
  });
});
