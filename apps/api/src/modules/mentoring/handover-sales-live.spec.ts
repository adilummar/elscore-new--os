import { liveSalesValues, withLiveSalesFields } from './handover-sales-live';

describe('live Sales values for the admission handover', () => {
  it('takes grade and curriculum from the subject requirements when the student record has none', () => {
    const v = liveSalesValues({ requirements: [{ gradeName: 'Grade 6', curriculumName: 'CBSE' }, { gradeName: 'Grade 6', curriculumName: 'CBSE' }] });
    expect(v['student.grade']).toBe('Grade 6');
    expect(v['student.curriculum']).toBe('CBSE');
  });

  it('prefers the student record, then lists different requirement values once each', () => {
    expect(liveSalesValues({ gradeName: 'Grade 8', requirements: [{ gradeName: 'Grade 6' }] })['student.grade']).toBe('Grade 8');
    expect(liveSalesValues({ requirements: [{ curriculumName: 'CBSE' }, { curriculumName: 'IGCSE' }, { curriculumName: 'CBSE' }] })['student.curriculum']).toBe('CBSE, IGCSE');
    expect(liveSalesValues({ currentGrade: ' 7th ' })['student.grade']).toBe('7th');
  });

  it('fills grade, curriculum and language into a snapshot that missed them, and takes them off the missing list', () => {
    const { transferred, missing } = withLiveSalesFields(
      [{ field: 'student.firstName', value: 'Reon' }],
      [
        { field: 'student.grade', reason: 'NOT_PROVIDED' },
        { field: 'student.curriculum', reason: 'NOT_PROVIDED' },
        { field: 'academic.preferredLanguage', reason: 'NOT_COLLECTED_IN_SALES' },
        { field: 'student.gender', reason: 'NOT_PROVIDED' },
      ],
      { teachingLanguage: 'English', requirements: [{ gradeName: 'Grade 6', curriculumName: 'CBSE' }] },
    );
    expect(transferred).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'student.grade', value: 'Grade 6' }),
      expect.objectContaining({ field: 'student.curriculum', value: 'CBSE' }),
      expect.objectContaining({ field: 'academic.preferredLanguage', value: 'English' }),
    ]));
    expect(missing.map((m) => m.field)).toEqual(['student.gender']);
  });

  it('never replaces a value the snapshot already holds', () => {
    const { transferred } = withLiveSalesFields([{ field: 'student.grade', value: 'Grade 9' }], [], { requirements: [{ gradeName: 'Grade 6' }] });
    expect(transferred).toEqual([{ field: 'student.grade', value: 'Grade 9' }]);
  });

  it('marks an empty language as not entered by Sales instead of not asked', () => {
    const { missing } = withLiveSalesFields([], [{ field: 'academic.preferredLanguage', reason: 'NOT_COLLECTED_IN_SALES' }], { teachingLanguage: '  ' });
    expect(missing).toEqual([{ field: 'academic.preferredLanguage', reason: 'NOT_PROVIDED' }]);
  });

  it('leaves everything as stored when the student cannot be read', () => {
    const t = [{ field: 'student.firstName', value: 'A' }];
    const m = [{ field: 'student.grade', reason: 'NOT_PROVIDED' }];
    expect(withLiveSalesFields(t, m, null)).toEqual({ transferred: t, missing: m });
  });
});
