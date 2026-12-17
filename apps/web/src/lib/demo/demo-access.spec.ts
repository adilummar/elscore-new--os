import { canRunDemoOperations, hasDemoStarted, isDemoCompanyWide, isSalesOnlyDemoViewer, personName } from './demo-access';

const perms = (...codes: string[]) => (code: string) => codes.includes(code);

describe('who may run demo preparation and the meeting link', () => {
  it('is not a Sales Counsellor with the staging demo permissions', () => {
    const sales = perms('demo.book', 'demo.cancel_own', 'demo.create', 'demo.read', 'demo.read_own', 'demo.reschedule_own', 'demo.update');
    const wide = isDemoCompanyWide(sales, ['SALES_COUNSELLOR']);
    expect(wide).toBe(false);
    expect(canRunDemoOperations(wide, 'coord-1', 'sales-1')).toBe(false);
    expect(canRunDemoOperations(wide, null, 'sales-1')).toBe(false);
  });

  it('is the demo staff, as the API counts them', () => {
    for (const role of ['CEO', 'DEMO_HEAD', 'DEMO_ADMIN', 'ACADEMIC_HEAD', 'OPERATIONS_MANAGER']) expect(isDemoCompanyWide(perms(), [role])).toBe(true);
    for (const code of ['demo.manage_team', 'demo.manage_all', 'demo.read_all']) expect(isDemoCompanyWide(perms(code), [])).toBe(true);
  });

  it('is the coordinator of this demo, and not another coordinator', () => {
    const wide = isDemoCompanyWide(perms('demo.coordinate'), ['DEMO_COORDINATOR']);
    expect(canRunDemoOperations(wide, 'coord-1', 'coord-1')).toBe(true);
    expect(canRunDemoOperations(wide, 'coord-2', 'coord-1')).toBe(false);
  });
});

describe('personName', () => {
  it('never shows "null" for a missing last name', () => {
    expect(personName('Student A', null)).toBe('Student A');
    expect(personName('Noor', 'Khan')).toBe('Noor Khan');
    expect(personName(' ', undefined)).toBe('Unknown Student');
  });
});

describe('hasDemoStarted', () => {
  const now = new Date('2026-12-12T08:00:00Z');
  it('hides Complete and No-Show until the start time', () => {
    expect(hasDemoStarted('2026-12-14T04:30:00Z', now)).toBe(false);
    expect(hasDemoStarted('2026-12-12T08:00:00Z', now)).toBe(true);
    expect(hasDemoStarted(null, now)).toBe(true);
  });
});

describe('isSalesOnlyDemoViewer', () => {
  const counsellor = perms('demo.book', 'demo.cancel_own', 'demo.read', 'demo.read_own', 'demo.reschedule_own');

  it('is a Sales Counsellor who only follows the demo', () => {
    expect(isSalesOnlyDemoViewer(counsellor, ['SALES_COUNSELLOR'], 'coord-1', 'sales-1')).toBe(true);
  });

  it('is not a Sales Head, who has team-wide demo rights', () => {
    expect(isSalesOnlyDemoViewer(perms('demo.manage_team'), ['SALES_HEAD'], 'coord-1', 'head-1')).toBe(false);
  });

  it('is not a Sales user who is this demo\'s coordinator', () => {
    expect(isSalesOnlyDemoViewer(counsellor, ['SALES_COUNSELLOR'], 'sales-1', 'sales-1')).toBe(false);
  });

  it('is not demo staff or the CEO', () => {
    expect(isSalesOnlyDemoViewer(perms(), ['DEMO_COORDINATOR'], 'coord-1', 'x')).toBe(false);
    expect(isSalesOnlyDemoViewer(perms(), ['CEO', 'SALES_HEAD'], 'coord-1', 'x')).toBe(false);
  });
});
