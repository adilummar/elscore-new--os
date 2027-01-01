import { DemoService } from './demo.service';

/** One WhatsApp message for several demos of a family (owner request 2027-01-01). */
const P = (firstName: string) => ({ employee: { firstName, lastName: '' } });
const booking = (id: string, child: string, subject: string, hour: number, o: object = {}) => ({
  id, legacyDemoId: 'old-' + id, leadId: 'l-1', status: 'ASSIGNED', operationalStage: 'LINK_SHARED', meetingLink: 'https://meet/' + id, coordinatorId: 'coord-1', bookedByUserId: 'x',
  scheduledDate: new Date(Date.UTC(2027, 0, 5, hour)), student: { firstName: child, lastName: '' }, coordinator: P('Maya'),
  lead: { id: 'l-1', firstName: 'Mueen', primaryPhone: '+971501234567', assignedToUserId: 'sales-1' },
  sessions: [{ subject: { name: subject }, tutorAssignments: [{ status: 'ACTIVE', tutor: P('Priya') }] }], ...o,
});
function setup(rows: any[], role = 'SALES_COUNSELLOR') {
  const find = async ({ where }: any) => rows.find((b) => where.OR.some((w: any) => w.id === b.id || (w.legacyDemoId && w.legacyDemoId === b.legacyDemoId))) ?? null;
  const demoBooking = { findFirst: jest.fn(find), findMany: jest.fn().mockResolvedValue(rows), update: jest.fn() };
  const demo = { findUnique: jest.fn().mockResolvedValue(null) };
  const prisma: any = { demoBooking, demo, $transaction: (fn: any) => fn({ demoBooking, demo }), userRole: { findMany: jest.fn().mockResolvedValue([{ role: { code: role } }]) } };
  const service = new DemoService(prisma, { recordInTx: jest.fn() } as any, {} as any, { getPermissionsForUser: jest.fn().mockResolvedValue(new Set()) } as any, { add: jest.fn() } as any);
  return { service, demoBooking };
}
const sales = { id: 'sales-1' } as any;
const family = () => [booking('b', 'Noor', 'English', 9), booking('a', 'Eesa', 'Maths', 7), booking('c', 'Noor', 'Arabic', 11)];

describe('one message for the demos of a family', () => {
  it('gives every demo its own details, soonest first, under one greeting', async () => {
    const { service } = setup(family());
    const { message, waUrl } = await service.getWhatsAppPreview('b', sales, ['a', 'c', 'old-b']);
    expect(message.match(/Hello/g)).toHaveLength(1);
    expect(message).toContain('3 demo classes have been scheduled.');
    expect(['*Eesa*', 'Subject: Maths', 'https://meet/a', '*Noor*', 'Subject: English', 'https://meet/b', 'Subject: Arabic', 'https://meet/c', 'Maya, Coordinator'].map((t) => message.indexOf(t))).toEqual(
      [...['*Eesa*', 'Subject: Maths', 'https://meet/a', '*Noor*', 'Subject: English', 'https://meet/b', 'Subject: Arabic', 'https://meet/c', 'Maya, Coordinator'].map((t) => message.indexOf(t))].sort((x, y) => x - y),
    );
    expect(message).toContain('11:00 AM UAE (12:30 PM IST)');
    expect(decodeURIComponent(waUrl!)).toContain(message);
  });

  it('names no coordinator when they differ, and keeps the usual message for one demo', async () => {
    const two = setup([booking('a', 'Eesa', 'Maths', 7), booking('b', 'Noor', 'English', 9, { coordinator: P('Aman') })]);
    expect((await two.service.getWhatsAppPreview('a', sales, ['b'])).message).not.toContain('Coordinator');
    expect((await two.service.getWhatsAppPreview('a', sales)).message).toContain('A demo class has been scheduled for *Eesa*');
  });

  it('marks every demo as sent', async () => {
    const { service, demoBooking } = setup(family());
    const sent = await service.recordWhatsAppOutreach('b', sales, ['a']);
    expect(demoBooking.update.mock.calls.map((c) => c[0].where.id)).toEqual(['b', 'a']);
    expect(sent.message).toContain('2 demo classes');
  });

  it.each([
    ['another family', { leadId: 'l-2', lead: { id: 'l-2', assignedToUserId: 'sales-1', primaryPhone: '+971501234567' } }, 'same family'],
    ['a demo of another counsellor', { lead: { id: 'l-1', assignedToUserId: 'other' } }, "Only the lead's Sales Counsellor"],
    ['a demo without a link', { operationalStage: 'TUTOR_ASSIGNED', meetingLink: null }, 'meeting link first'],
    ['a cancelled demo', { status: 'CANCELLED' }, 'finished or cancelled'],
  ])('is refused for %s, and nothing is marked', async (_, change, text) => {
    const { service, demoBooking } = setup([booking('a', 'Eesa', 'Maths', 7), booking('b', 'Noor', 'English', 9, change)]);
    await expect(service.recordWhatsAppOutreach('a', sales, ['b'])).rejects.toThrow(text);
    expect(demoBooking.update).not.toHaveBeenCalled();
  });

  it('the Sales Head cannot send it', async () => {
    const { service, demoBooking } = setup(family(), 'SALES_HEAD');
    await expect(service.recordWhatsAppOutreach('b', { id: 'head' } as any, ['a'])).rejects.toThrow('Sales Head can view');
    expect(demoBooking.update).not.toHaveBeenCalled();
  });
});

describe('the demos of a family', () => {
  it('lists the open ones to the counsellor of the lead', async () => {
    const { service, demoBooking } = setup(family());
    expect(await service.getFamilyDemos('old-b', sales)).toMatchObject([{ id: 'b', studentName: 'Noor', subject: 'English' }, { id: 'a' }, { id: 'c' }]);
    expect(demoBooking.findMany.mock.calls[0][0].where).toEqual({ leadId: 'l-1', status: { in: ['SCHEDULED', 'ASSIGNED', 'IN_PROGRESS'] } });
  });

  it('shows a coordinator only their own, another counsellor none, and an unknown demo none', async () => {
    const rows = [booking('a', 'Eesa', 'Maths', 7), booking('b', 'Noor', 'English', 9, { coordinatorId: 'coord-2' })];
    expect(await setup(rows, 'DEMO_COORDINATOR').service.getFamilyDemos('a', { id: 'coord-1' } as any)).toMatchObject([{ id: 'a' }]);
    expect(await setup(rows).service.getFamilyDemos('a', { id: 'other' } as any)).toEqual([]);
    expect(await setup(rows).service.getFamilyDemos('zz', sales)).toEqual([]);
  });
});
