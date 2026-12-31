import { canRunDemoOperations, canUpdateParentStatus, hasDemoStarted, isDemoCompanyWide, isDemoTeamFor, isSalesOnlyDemoViewer, personName } from './demo-access';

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

  it('is a Sales Head, whatever demo permissions the role holds', () => {
    expect(isSalesOnlyDemoViewer(perms('demo.manage_team', 'demo.manage_all'), ['SALES_HEAD'], 'coord-1', 'head-1')).toBe(true);
    expect(isSalesOnlyDemoViewer(perms('demo.manage_team'), ['SALES_HEAD'], 'head-1', 'head-1')).toBe(true);
  });

  it('is not a Sales Head who also runs demos', () => {
    expect(isSalesOnlyDemoViewer(perms(), ['SALES_HEAD', 'DEMO_HEAD'], 'coord-1', 'x')).toBe(false);
    // A coordinator runs only the demos they coordinate.
    expect(isSalesOnlyDemoViewer(perms(), ['SALES_HEAD', 'DEMO_COORDINATOR'], 'x', 'x')).toBe(false);
  });

  it('is not a Sales user who is this demo\'s coordinator', () => {
    expect(isSalesOnlyDemoViewer(counsellor, ['SALES_COUNSELLOR'], 'sales-1', 'sales-1')).toBe(false);
  });

  it('is not demo staff or the CEO', () => {
    expect(isSalesOnlyDemoViewer(perms(), ['DEMO_COORDINATOR'], 'coord-1', 'x')).toBe(false);
    expect(isSalesOnlyDemoViewer(perms(), ['CEO', 'SALES_HEAD'], 'coord-1', 'x')).toBe(false);
  });
});

describe('canUpdateParentStatus', () => {
  const none = () => false;
  it('is for the counsellor of the lead, and the booker only while nobody owns it', () => {
    expect(canUpdateParentStatus(none, ['SALES_COUNSELLOR'], { ownerId: 's1', bookedById: 'x' }, 's1')).toBe(true);
    expect(canUpdateParentStatus(none, ['SALES_COUNSELLOR'], { ownerId: 's2', bookedById: 's1' }, 's1')).toBe(false);
    expect(canUpdateParentStatus(none, ['SALES_COUNSELLOR'], { bookedById: 's1' }, 's1')).toBe(true);
    expect(canUpdateParentStatus(none, ['SALES_COUNSELLOR'], {}, undefined)).toBe(false);
  });
  it('is not for the Demo team, whatever demo rights they hold, or the Sales Head', () => {
    const demoRights = (c: string) => c.startsWith('demo.');
    for (const role of ['DEMO_COORDINATOR', 'DEMO_ADMIN', 'DEMO_HEAD']) expect(canUpdateParentStatus(demoRights, [role], { ownerId: 's1' }, 'd1')).toBe(false);
    expect(canUpdateParentStatus(demoRights, ['SALES_HEAD'], { ownerId: 'h1' }, 'h1')).toBe(false);
    expect(canUpdateParentStatus(none, ['CEO'], { ownerId: 's1' }, 'c1')).toBe(true);
  });
});

describe('isDemoTeamFor', () => {
  it('is the Demo Head and Demo Admin on any demo, a coordinator only on their own', () => {
    expect(isDemoTeamFor(['DEMO_HEAD'], null, 'x')).toBe(true);
    expect(isDemoTeamFor(['DEMO_ADMIN'], 'coord-1', 'x')).toBe(true);
    expect(isDemoTeamFor(['DEMO_COORDINATOR'], 'coord-1', 'coord-1')).toBe(true);
    expect(isDemoTeamFor(['DEMO_COORDINATOR'], 'coord-1', 'coord-2')).toBe(false);
    expect(isDemoTeamFor(['SALES_HEAD'], 'coord-1', 'head-1')).toBe(false);
  });
});
