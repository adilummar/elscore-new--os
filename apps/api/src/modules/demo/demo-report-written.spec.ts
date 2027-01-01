import { onlyWritten } from './demo-report-written';

const roadmap = { recommendationPlan: '4-week foundational plan (1 month)', recommendedClassCount: 8, recommendedFrequency: '2 classes/week', preferredDurationMin: 60, preferredTiming: 'Evening (5:00 PM - 7:00 PM)', recommendedSubjects: null, remarks: null };
const academicPlan = { learningGoal: 'Master core foundational concepts and improve problem-solving', targetChapters: 'Chapters 1-3 curriculum coverage', studyApproach: 'Interactive conceptual walkthrough with practice exercises', milestones: 'Week 2 progress checkpoint, Week 4 milestone assessment' };

describe('a demo report shows only what someone wrote', () => {
  it('drops parts that hold nothing but ready-made text, or nothing at all', () => {
    expect(onlyWritten({ id: 'b', roadmap, academicPlan })).toEqual({ id: 'b', roadmap: null, academicPlan: null });
    const empty = { recommendationPlan: '', recommendedClassCount: 0, recommendedFrequency: '', preferredDurationMin: 60, preferredTiming: '' };
    expect(onlyWritten({ roadmap: empty, academicPlan: { learningGoal: '', targetChapters: '', studyApproach: '', milestones: null } })).toEqual({ roadmap: null, academicPlan: null });
  });

  it('keeps what was written beside it', () => {
    const shown = onlyWritten({ roadmap: { ...roadmap, preferredTiming: 'Friday 6 PM' }, academicPlan: { ...academicPlan, learningGoal: 'Read Arabic aloud' } });
    expect(shown.roadmap).toMatchObject({ recommendationPlan: '', recommendedClassCount: 0, recommendedFrequency: '', preferredTiming: 'Friday 6 PM' });
    expect(shown.academicPlan).toEqual({ learningGoal: 'Read Arabic aloud', targetChapters: '', studyApproach: '', milestones: '' });
  });

  it('leaves a real plan with 8 classes as it is, and a booking without these parts', () => {
    const real = { ...roadmap, recommendationPlan: 'Algebra catch-up' };
    expect(onlyWritten({ roadmap: real }).roadmap).toEqual(real);
    expect(onlyWritten({ id: 'b' } as object)).toEqual({ id: 'b' });
    expect(onlyWritten(null)).toBeNull();
  });
});
