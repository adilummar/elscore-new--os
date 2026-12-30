import { arrivedSince, hrefOf, isUnread, newestTime, type Alert } from './alerts';

const a = (id: string, createdAt: string, o: Partial<Alert> = {}): Alert => ({ id, type: 'T', message: id, action: null, entityType: null, entityId: null, readAt: null, createdAt, ...o });

describe('alerts', () => {
  const inbox = {
    todo: [a('t1', '2026-12-29T08:00:00.000Z')],
    updates: [a('u1', '2026-12-29T09:00:00.000Z'), a('done', '2026-12-29T10:00:00.000Z', { done: true }), a('read', '2026-12-29T11:00:00.000Z', { readAt: 'x' })],
  };
  it('pops up only what is new, unread and still matters, newest first', () => {
    expect(arrivedSince(inbox, '2026-12-29T07:00:00.000Z').map((x) => x.id)).toEqual(['u1', 't1']);
    expect(arrivedSince(inbox, '2026-12-29T09:00:00.000Z')).toEqual([]);
  });
  it('finds the newest time across both lists', () => {
    expect(newestTime(inbox)).toBe('2026-12-29T11:00:00.000Z');
    expect(newestTime({ todo: [], updates: [] })).toBeNull();
  });
  it('finished work has no unread dot', () => expect(isUnread(a('x', '', { done: true }))).toBe(false));
  it('opens the alert\'s page, or the candidate for older hiring alerts', () => {
    expect(hrefOf(a('x', '', { action: '/leads/1' }))).toBe('/leads/1');
    expect(hrefOf(a('x', '', { entityType: 'TutorLead', entityId: 'c' }))).toBe('/tutor-hr/hiring/candidates/c');
    expect(hrefOf(a('x', ''))).toBeNull();
  });
});
