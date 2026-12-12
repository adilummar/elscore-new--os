import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GradeRef, describeGrades, initialSubjectGrades, shortGrade, splitGrades, tapLadder, withLadder } from './grade-ladder';
import { SubjectGradePicker } from './SubjectGradePicker';

const names = ['Kindergarten', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Grade 9', 'Grade 10', 'Grade 11', 'Grade 12', 'O Level', 'A Level', 'IB MYP'];
const grades: GradeRef[] = names.map((name, i) => ({ id: `g${i}`, name, sortOrder: i + 1 }));
const { ladder, other } = splitGrades(grades);
const L = ladder.map((g) => g.id);
const name = (ids: string[]) => ids.map((id) => grades.find((g) => g.id === id)!.name);

describe('grade ladder', () => {
  it('puts school grades on the ladder and O Level, A Level and IB beside it', () => {
    expect(ladder.map((g) => g.name)).toEqual(names.slice(0, 13));
    expect(other.map((g) => g.name)).toEqual(['O Level', 'A Level', 'IB MYP']);
    expect(shortGrade(ladder[0])).toBe('KG');
    expect(shortGrade(ladder[7])).toBe('7');
  });

  it('tapping Grade 7 selects KG to Grade 7', () => {
    expect(name(tapLadder(L, [], 'g7'))).toEqual(names.slice(0, 8));
  });

  it('tap 8, then tap 2: KG to 2 are removed, leaving Grade 3 to Grade 8', () => {
    const upTo8 = tapLadder(L, [], 'g8');
    expect(name(tapLadder(L, upTo8, 'g2'))).toEqual(['Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8']);
  });

  it('tapping the highest selected grade removes just that one; tapping a higher one extends', () => {
    const upTo8 = tapLadder(L, [], 'g8');
    expect(name(tapLadder(L, upTo8, 'g8')).at(-1)).toBe('Grade 7');
    expect(name(tapLadder(L, upTo8, 'g10')).at(-1)).toBe('Grade 10');
    const from3 = tapLadder(L, upTo8, 'g2');
    expect(name(tapLadder(L, from3, 'g1'))[0]).toBe('Grade 1'); // tapping below extends down
  });

  it('a single selected grade tapped again clears it', () => {
    expect(tapLadder(L, ['g5'], 'g5')).toEqual([]);
  });

  it('keeps other levels when the ladder changes', () => {
    expect(withLadder(L, ['g2', 'g13'], ['g0', 'g1'])).toEqual(['g0', 'g1', 'g13']);
  });

  it('describes runs and all grades', () => {
    const pick = (ids: string[]) => ids.map((id) => grades.find((g) => g.id === id)!);
    expect(describeGrades(pick(tapLadder(L, [], 'g8')), ladder)).toBe('Kindergarten to Grade 8');
    expect(describeGrades(pick([...L, 'g13']), ladder)).toBe('All grades (Kindergarten to Grade 12), O Level');
    expect(describeGrades(pick(['g3', 'g5']), ladder)).toBe('Grade 3, Grade 5');
  });

  it('older candidates start with every saved grade under every saved subject', () => {
    expect(initialSubjectGrades({ subjects: [{ subjectId: 'm' }, { subjectId: 'e' }], grades: [{ gradeId: 'g1' }, { gradeId: 'g2' }] })).toEqual([
      { subjectId: 'm', gradeIds: ['g1', 'g2'] },
      { subjectId: 'e', gradeIds: ['g1', 'g2'] },
    ]);
    expect(initialSubjectGrades({ subjects: [{ subjectId: 'm' }, { subjectId: 'e' }], subjectGrades: [{ subjectId: 'm', gradeId: 'g3' }] })).toEqual([
      { subjectId: 'm', gradeIds: ['g3'] },
      { subjectId: 'e', gradeIds: [] },
    ]);
  });
});

describe('the subject and grade picker', () => {
  it('offers only KG to Grade 12, and keeps a level saved earlier as a removable note', () => {
    const m = renderToStaticMarkup(React.createElement(SubjectGradePicker, {
      subjects: [{ id: 'm', name: 'Mathematics' }], grades, value: [{ subjectId: 'm', gradeIds: ['g5', 'g14'] }], onChange: () => undefined,
    }));
    expect(m).not.toContain('aria-label="Mathematics: O Level"');
    expect(m).not.toContain('aria-label="Mathematics: A Level"');
    expect(m).toContain('Saved earlier:');
    expect(m).toContain('aria-label="Remove A Level from Mathematics"');
  });

  it('shows each picked subject with its own grade row and summary', () => {
    const m = renderToStaticMarkup(React.createElement(SubjectGradePicker, {
      subjects: [{ id: 'm', name: 'Mathematics' }, { id: 'e', name: 'English' }, { id: 'p', name: 'Physics' }],
      grades,
      value: [{ subjectId: 'm', gradeIds: tapLadder(L, [], 'g8') }, { subjectId: 'e', gradeIds: [] }],
      onChange: () => undefined,
    }));
    const t = m.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(t).toContain('Kindergarten to Grade 8');
    expect(t).toContain('No grades picked yet');
    expect(t).toContain('All grades');
    expect(t).not.toContain('O Level');
    expect(t).not.toContain('IB MYP');
    expect(m).toContain('aria-label="Mathematics: Grade 8"');
    expect(m).toContain('aria-label="English grades"');
    expect(m).not.toContain('aria-label="Physics grades"');
    expect(m).not.toMatch(/[–—]/);
  });
});
