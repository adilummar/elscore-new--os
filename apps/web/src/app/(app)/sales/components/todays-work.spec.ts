import { ofPerson, openCounts, peopleIn, type WorkItem } from './todays-work';

const item = (over: Partial<WorkItem>): WorkItem => ({ id: 'x', kind: 'lead', task: 'First contact', name: 'Omar', detail: '', at: '2026-12-31T05:00:00Z', timed: false, state: 'today', ownerId: 'a', owner: 'Asha', href: '/leads/1', ...over });

describe("Today's workspace", () => {
  const items = [item({}), item({ kind: 'followUp', state: 'late', ownerId: null, owner: 'No owner' }), item({ kind: 'demo', state: 'done', ownerId: 'b', owner: 'Bilal' })];

  it('counts only the work still to do', () => {
    expect(openCounts(items)).toEqual({ all: 2, lead: 1, followUp: 1, demo: 0, quotation: 0, payment: 0 });
  });

  it('lists the people with work, and the work of one person or of nobody', () => {
    expect(peopleIn(items).map((p) => p.name)).toEqual(['Asha', 'Bilal', 'No owner']);
    expect(ofPerson(items, 'none')).toHaveLength(1);
    expect(ofPerson(items, 'b')[0]!.kind).toBe('demo');
    expect(ofPerson(items, '')).toHaveLength(3);
  });
});
