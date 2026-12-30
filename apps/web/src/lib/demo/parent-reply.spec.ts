import { parentChoices, parentReplyText } from './parent-reply';

const now = new Date('2026-12-29T10:00:00Z');
const open = (demo: Parameters<typeof parentChoices>[0]) => parentChoices(demo, now).filter((c) => !c.blocked).map((c) => c.value);

describe('parent status', () => {
  it('offers "will join" only once the link is ready, and no-show only once the demo started', () => {
    expect(open({ operationalStage: 'VALID_DEMO', scheduledAt: '2026-12-30T10:00:00Z' })).toEqual(['NO_ANSWER', 'NEW_TIME', 'NOT_COMING']);
    expect(open({ operationalStage: 'LINK_SHARED', scheduledAt: '2026-12-29T09:00:00Z' })).toEqual(['CONFIRMED', 'NO_ANSWER', 'NEW_TIME', 'NOT_COMING', 'NO_SHOW']);
  });

  it('does not offer "no answer" for a parent who confirmed', () => {
    expect(open({ operationalStage: 'PARENT_CONFIRMATION', parentConfirmedAt: 'x', scheduledAt: '2026-12-30T10:00:00Z' })).toEqual(['CONFIRMED', 'NEW_TIME', 'NOT_COMING']);
  });

  it('names the last reply until the parent confirms', () => {
    expect(parentReplyText({ parentReply: 'NEW_TIME' })).toBe('Wants another time');
    expect(parentReplyText({ parentReply: 'NEW_TIME', parentConfirmedAt: 'x' })).toBeNull();
    expect(parentReplyText({})).toBeNull();
  });
});
