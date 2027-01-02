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

  it('fills the learning profile from the named parts of the Sales notes', () => {
    const notes = 'Calls after 6.\n--- Student Concern ---\nForgets formulas\n--- Parent Concern ---\nLow marks\n--- Student Engagement ---\nShy\n--- Expectation ---\nA grade by June';
    const { transferred, missing } = withLiveSalesFields(
      [],
      [{ field: 'parentExpectations', reason: 'NOT_COLLECTED_IN_SALES' }, { field: 'studentEngagement', reason: 'NOT_COLLECTED_IN_SALES' }],
      { notes },
    );
    const value = (field: string) => transferred.find((t) => t.field === field)?.value;
    expect(value('parentExpectations')).toBe('A grade by June');
    expect(value('studentEngagement')).toBe('Shy');
    expect(value('student.learningConcerns')).toBe('Student concern: Forgets formulas\nParent concern: Low marks');
    expect(missing).toEqual([]);
  });

  it('keeps bullet lists readable and ignores an empty bullet', () => {
    const { transferred } = withLiveSalesFields([], [], { notes: '--- Student Concern ---\n• Slow\n• Careless\n--- Expectation ---\n• ' });
    expect(transferred).toEqual([{ field: 'student.learningConcerns', source: 'STUDENT', value: 'Student concern:\n• Slow\n• Careless' }]);
  });

  it('keeps a learning profile box pending when Sales left it empty', () => {
    const { transferred, missing } = withLiveSalesFields([], [{ field: 'studentEngagement', reason: 'NOT_COLLECTED_IN_SALES' }], { notes: 'Only a general note' });
    expect(transferred).toEqual([]);
    expect(missing).toEqual([{ field: 'studentEngagement', reason: 'NOT_PROVIDED' }]);
  });

  it('leaves everything as stored when the student cannot be read', () => {
    const t = [{ field: 'student.firstName', value: 'A' }];
    const m = [{ field: 'student.grade', reason: 'NOT_PROVIDED' }];
    expect(withLiveSalesFields(t, m, null)).toEqual({ transferred: t, missing: m });
  });
});
