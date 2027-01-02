/**
 * The student learning profile, read from the student's notes.
 *
 * Sales fills in named boxes for a student (Student Concern, Parent Concern, Student Problems, Student Engagement, Expectation). They are
 * stored in one text as "--- Title ---" parts; the web form that writes them is apps/web/src/lib/student-notes.ts. The titles are stored
 * data, so both files must use the same ones.
 */
const TITLES = ['Student Concern', 'Parent Concern', 'Student Issue', 'Student Engagement', 'Expectation'] as const;
type Title = (typeof TITLES)[number];

const SPLIT_RE = new RegExp(`--- (${TITLES.join('|')}) ---`);

/** What Sales calls each kind of concern. They share one box for the Mentor, so each keeps its name there. */
const CONCERNS: ReadonlyArray<[Title, string]> = [
  ['Student Concern', 'Student concern'],
  ['Parent Concern', 'Parent concern'],
  ['Student Issue', 'Student problems'],
];

export interface LearningProfile {
  parentExpectations: string | null;
  studentEngagement: string | null;
  'student.learningConcerns': string | null;
}

export function learningProfileFromNotes(raw: string | null | undefined): LearningProfile {
  const parts = (raw ?? '').split(SPLIT_RE);
  const byTitle = new Map<string, string>();
  for (let i = 1; i < parts.length; i += 2) byTitle.set(parts[i], (parts[i + 1] ?? '').trim());
  // The Sales form has a bullet button, so a box can hold nothing but an empty bullet.
  const of = (title: Title): string | null => {
    const value = byTitle.get(title) ?? '';
    return value.replace(/[•\s]/g, '') ? value : null;
  };
  const concerns = CONCERNS.flatMap(([title, label]) => {
    const value = of(title);
    if (!value) return [];
    return [value.includes('\n') ? `${label}:\n${value}` : `${label}: ${value}`];
  });
  return {
    parentExpectations: of('Expectation'),
    studentEngagement: of('Student Engagement'),
    'student.learningConcerns': concerns.length > 0 ? concerns.join('\n') : null,
  };
}
