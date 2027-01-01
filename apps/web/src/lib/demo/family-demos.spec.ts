import { demoStateBySubject } from './booking-rules';
import { groupDemos } from './group-demos';
import { isSameDemo, shareableWith, whyNotFor } from './parent-reply';
import { buildDefaultSessionRows } from '@/app/(app)/leads/[id]/components/BookDemoDialog';

const now = new Date('2027-01-05T08:00:00Z');
const demo = (o: object = {}) => ({ id: 'b', legacyDemoId: 'd', studentName: 'Noor', subject: 'English', scheduledAt: '2027-01-05T10:00:00Z', operationalStage: 'LINK_SHARED', ...o });

describe('several demos of one family', () => {
  it('keeps the demos of a student together where their first one stands', () => {
    const list = [['1', 'noor'], ['2', 'eesa'], ['3', 'noor'], ['4', 'omar']].map(([id, s]) => ({ id, s }));
    expect(groupDemos(list, (d) => d.s).map((g) => g.demos.map((d) => d.id))).toEqual([['1', '3'], ['2'], ['4']]);
  });

  it('the booking form fills in only the subjects without a demo', () => {
    const on = (subjectId: string, status: string, o: object = {}) => ({ status, sessions: [{ subjectId }], ...o });
    const student = {
      demoBookings: [on('english', 'ASSIGNED'), on('maths', 'COMPLETED'), on('hindi', 'NO_SHOW', { legacyDemoId: 'x' }), on('arabic', 'CANCELLED'), on('arabic', 'COMPLETED'), on('arabic', 'SCHEDULED')],
      demos: [{ id: 'x', status: 'SCHEDULED', subjectId: 'hindi' }, { id: 'y', status: 'COMPLETED', subjectId: 'french' }],
    };
    const states = demoStateBySubject(student);
    expect(Object.fromEntries(states)).toEqual({ english: 'OPEN', maths: 'DONE', arabic: 'OPEN', french: 'DONE' });
    const subjects = ['english', 'maths', 'hindi', 'physics'].map((subjectId) => ({ id: 'r-' + subjectId, subjectId }));
    expect(buildDefaultSessionRows(subjects, states).map((r) => r.subjectId)).toEqual(['hindi', 'physics']);
    expect(buildDefaultSessionRows(subjects.slice(0, 2), states)).toMatchObject([{ subjectId: '' }]);
    expect(demoStateBySubject(null).size).toBe(0);
  });

  it('says why an answer does not fit another demo', () => {
    expect(whyNotFor('CONFIRMED', demo(), now)).toBeUndefined();
    expect(whyNotFor('CONFIRMED', demo({ operationalStage: 'PREPARATION' }), now)).toBe('after the meeting link is added');
    expect(whyNotFor('NO_SHOW', demo(), now)).toBe('after the demo starts');
    expect(whyNotFor('NO_ANSWER', demo({ parentConfirmedAt: '2027-01-04T10:00:00Z' }), now)).toBe('already confirmed');
  });

  it('offers for one message only demos with a link that have not started', () => {
    const list = [demo(), demo({ id: 'late', scheduledAt: '2027-01-05T07:00:00Z' }), demo({ id: 'nolink', operationalStage: 'TUTOR_ASSIGNED' })];
    expect(shareableWith(list, now).map((d) => d.id)).toEqual(['b']);
    expect(isSameDemo(demo(), ['d'])).toBe(true);
    expect(isSameDemo(demo({ legacyDemoId: null }), ['d', undefined])).toBe(false);
  });
});
