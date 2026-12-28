import { mentoringSummary } from './mentoring-summary';

describe('mentoringSummary', () => {
  it('names the Mentor, the class status and the classes done', () => {
    expect(mentoringSummary({ status: 'ACTIVATED', mentorName: 'Maya M', classesDone: 12 })).toBe('Mentor: Maya M · Classes running · 12 classes done');
    expect(mentoringSummary({ status: 'STUDENT_PAUSED', mentorName: 'Maya M', classesDone: 1 })).toBe('Mentor: Maya M · Classes paused · 1 class done');
  });

  it('says classes have not started while the student is being set up', () => {
    for (const status of ['ACTIVATION_IN_PROGRESS', 'ACTIVATION_ON_HOLD', 'PENDING_FINAL_APPROVAL']) {
      expect(mentoringSummary({ status, mentorName: 'Maya M', classesDone: 0 })).toBe('Mentor: Maya M · Classes not started · 0 classes done');
    }
  });

  it('says when there is no Mentor yet', () => {
    expect(mentoringSummary({ status: 'AWAITING_ALLOCATION' })).toBe('No Mentor yet · Classes not started · 0 classes done');
    expect(mentoringSummary(null)).toBe('Handover not finished');
  });
});
