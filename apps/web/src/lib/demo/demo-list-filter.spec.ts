import { activeFilterCount, applyDemoFilters, demoStageCounts, demoTutors, filterOptions, NO_DEMO_FILTERS, NOT_ASSIGNED, type DemoListFilters } from './demo-list-filter';

const person = (firstName: string, lastName = '') => ({ email: `${firstName}@x.com`, employee: { firstName, lastName } });
const demos = [
  { id: 'old', businessId: 'DMO-0001', scheduledAt: '2026-09-23T11:01:00Z', student: { firstName: 'Sharath', lastName: null }, subject: { name: 'Maths' }, tutor: person('Priya', 'S') },
  // 21:00 UTC is already 24 December in India.
  { id: 'late', businessId: 'DMO-0050', scheduledAt: '2026-12-23T21:00:00Z', student: { firstName: 'Alice', lastName: 'Smith' }, subject: { name: 'Physics' }, coordinator: person('Aman') },
  {
    id: 'new', businessId: 'DMO-0067', scheduledAt: '2026-12-28T06:45:00Z', student: { firstName: 'Noor', lastName: 'Khan' }, subject: { name: 'Maths' },
    booking: { coordinator: person('Aman'), sessions: [{ subject: { name: 'Maths' } }, { subject: { name: 'Physics' }, tutorAssignments: [{ tutor: person('Rahul', 'V') }] }] },
  },
  { id: 'undated', scheduledAt: null, student: { firstName: 'Zed' } },
];
const ids = (f: Partial<DemoListFilters>) => applyDemoFilters(demos, { ...NO_DEMO_FILTERS, ...f }).map((d) => d.id);

describe('demo list filters', () => {
  it('shows the newest demo first, and the oldest first on request', () => {
    expect(ids({})).toEqual(['new', 'late', 'old', 'undated']);
    expect(ids({ sort: 'oldest' })).toEqual(['old', 'late', 'new', 'undated']);
    expect(demos[0].id).toBe('old'); // the loaded list itself is not reordered
  });

  it('finds a student or a demo number', () => {
    expect(ids({ search: ' khan noor ' })).toEqual(['new']);
    expect(ids({ search: 'dmo-0001' })).toEqual(['old']);
    expect(ids({ search: 'nobody' })).toEqual([]);
  });

  it('filters by India day, both ends included', () => {
    expect(ids({ from: '2026-12-24', to: '2026-12-24' })).toEqual(['late']);
    expect(ids({ to: '2026-12-23' })).toEqual(['old']);
    expect(ids({ from: '2026-12-24' })).toEqual(['new', 'late']);
  });

  it('filters by subject, tutor and coordinator across all sessions', () => {
    expect(ids({ subject: 'Physics' })).toEqual(['new', 'late']);
    expect(ids({ tutor: 'Rahul V' })).toEqual(['new']);
    expect(ids({ tutor: NOT_ASSIGNED })).toEqual(['late', 'undated']);
    expect(ids({ coordinator: 'Aman', subject: 'Maths' })).toEqual(['new']);
    expect(ids({ coordinator: NOT_ASSIGNED })).toEqual(['old', 'undated']);
  });

  it('filters by stage and counts each stage', () => {
    const list = [{ id: 'a', operationalStage: 'COMPLETED' }, { id: 'b', operationalStage: 'CANCELLED' }, { id: 'c', operationalStage: 'COMPLETED' }];
    expect(demoStageCounts(list)).toEqual({ COMPLETED: 2, CANCELLED: 1 });
    expect(applyDemoFilters(list, { ...NO_DEMO_FILTERS, stage: 'COMPLETED' }).map((d) => d.id)).toEqual(['a', 'c']);
    expect(applyDemoFilters(list, { ...NO_DEMO_FILTERS, stage: 'NOT_SHOW' })).toEqual([]);
    expect(activeFilterCount({ ...NO_DEMO_FILTERS, stage: 'COMPLETED' })).toBe(1);
  });

  it('offers the names on screen and keeps the chosen one', () => {
    expect(filterOptions(demos, demoTutors, '')).toEqual(['Priya S', 'Rahul V']);
    expect(filterOptions([], demoTutors, 'Rahul V')).toEqual(['Rahul V']);
    expect(filterOptions([], demoTutors, NOT_ASSIGNED)).toEqual([]);
  });

  it('counts filters, not the order', () => {
    expect(activeFilterCount({ ...NO_DEMO_FILTERS, sort: 'oldest', search: ' ' })).toBe(0);
    expect(activeFilterCount({ ...NO_DEMO_FILTERS, tutor: 'Priya S', from: '2026-12-01' })).toBe(2);
  });
});
