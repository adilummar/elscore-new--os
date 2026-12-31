import { EmployeeCheckoutListener } from './listeners/employee-checkout.listener';
import { FollowUpOverdueProcessor } from './processors/follow-up-overdue.processor';
import { FollowUpReminderProcessor } from './processors/follow-up-reminder.processor';

const MINUTE = 60_000;

function setup(isArchived: boolean, minutesFromNow: number) {
  const fup = {
    id: 'f-1', businessId: 'FUP-0001', status: 'SCHEDULED', leadId: 'lead-1', scheduledAt: new Date(Date.now() + minutesFromNow * MINUTE),
    lead: { firstName: 'Test', lastName: 'Lead', businessId: 'LD-1', assignedToUserId: 'u-1', isArchived },
  };
  const prisma: any = {
    followUp: { findUnique: jest.fn().mockResolvedValue(fup), findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    $transaction: jest.fn((cb: (tx: unknown) => unknown) => cb(prisma)),
  };
  const alerts: any = { deliver: jest.fn(), safely: jest.fn((_name: string, run: () => unknown) => run()) };
  return { prisma, alerts };
}

describe('follow-up alerts and archived leads', () => {
  it.each([[true, 0], [false, 1]])('reminder: lead archived %s sends %i alerts', async (archived, sent) => {
    const { prisma, alerts } = setup(archived, 10);
    await new FollowUpReminderProcessor(prisma, alerts).remind('f-1');
    expect(alerts.deliver).toHaveBeenCalledTimes(sent);
  });

  it.each([[true, 0], [false, 1]])('overdue: lead archived %s sends %i alerts, and the record is still marked overdue', async (archived, sent) => {
    const { prisma, alerts } = setup(archived, -1);
    await new FollowUpOverdueProcessor(prisma, { recordInTx: jest.fn() } as any, alerts).markOverdue('f-1');
    expect(prisma.followUp.updateMany.mock.calls[0][0].data).toEqual({ status: 'OVERDUE' });
    expect(alerts.deliver).toHaveBeenCalledTimes(sent);
  });

  it('check-out alert to the Sales Head counts follow-ups of leads that are not archived', async () => {
    const { prisma } = setup(false, -1);
    const listener = new EmployeeCheckoutListener(prisma, { get: () => 'Asia/Dubai' } as any, { add: jest.fn() } as any);
    await listener.handleEmployeeCheckedOut({ userId: 'u-1', employeeId: 'e-1', checkedOutAt: new Date() });
    expect(prisma.followUp.findMany.mock.calls[0][0].where.lead).toEqual({ assignedToUserId: 'u-1', isArchived: false });
  });
});
