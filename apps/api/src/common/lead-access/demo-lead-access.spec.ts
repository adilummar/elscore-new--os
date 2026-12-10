import { demoTeamLeadWhere, demoTeamWorksOnLead } from './demo-lead-access';

describe('Demo team access to a family (lead.work.demo)', () => {
  it('gives nothing without lead.work.demo, even with company-wide demo access', () => {
    expect(demoTeamLeadWhere('u1', new Set(['demo.read_all', 'demo.coordinate']))).toBeNull();
  });

  it('covers every lead with a demo for the Demo Head and Admin', () => {
    expect(demoTeamLeadWhere('u1', new Set(['lead.work.demo', 'demo.read_all']))).toEqual({ demoBookings: { some: {} } });
  });

  it('covers only the families a coordinator handles', () => {
    expect(demoTeamLeadWhere('coord-1', new Set(['lead.work.demo']))).toEqual({
      demoBookings: { some: { coordinatorId: 'coord-1' } },
    });
  });

  it('checks one lead against that rule', async () => {
    const db = { lead: { count: jest.fn().mockResolvedValue(1) } };
    await expect(demoTeamWorksOnLead(db, 'lead-1', 'coord-1', new Set(['lead.work.demo']))).resolves.toBe(true);
    expect(db.lead.count).toHaveBeenCalledWith({
      where: { AND: [{ id: 'lead-1' }, { demoBookings: { some: { coordinatorId: 'coord-1' } } }] },
    });

    db.lead.count.mockResolvedValue(0);
    await expect(demoTeamWorksOnLead(db, 'lead-2', 'coord-1', new Set(['lead.work.demo']))).resolves.toBe(false);
    await expect(demoTeamWorksOnLead(db, 'lead-1', 'sales-1', new Set(['lead.read']))).resolves.toBe(false);
  });
});
