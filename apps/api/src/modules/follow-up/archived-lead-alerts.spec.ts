import { EmployeeCheckoutListener } from './listeners/employee-checkout.listener';
import { FollowUpOverdueProcessor } from './processors/follow-up-overdue.processor';
import { FollowUpReminderProcessor } from './processors/follow-up-reminder.processor';

function setup(isArchived: boolean) {
  const fup = { id: 'f-1', businessId: 'FUP-0001', status: 'SCHEDULED', leadId: 'lead-1', scheduledAt: new Date(Date.now() - 60_000) };
  const prisma: any = {
    followUp: { findUnique: jest.fn().mockResolvedValue(fup), findMany: jest.fn().mockResolvedValue([]), update: jest.fn() },
    lead: { findUnique: jest.fn().mockResolvedValue({ assignedToUserId: 'u-1', isArchived }) },
    notification: { create: jest.fn() },
    $transaction: jest.fn((cb: (tx: unknown) => unknown) => cb(prisma)),
  };
  return prisma;
}
const job = (name: string) => ({ name, data: { idempotencyKey: 'k', followUpId: 'f-1' } });

describe('follow-up alerts and archived leads', () => {
  it.each([[true, 0], [false, 1]])('reminder: lead archived %s sends %i alerts', async (archived, sent) => {
    const prisma = setup(archived);
    await (new FollowUpReminderProcessor(prisma) as any).processJob(job('followup-reminder'));
    expect(prisma.notification.create).toHaveBeenCalledTimes(sent);
  });

  it.each([[true, 0], [false, 1]])('overdue: lead archived %s sends %i alerts, and the record is still marked overdue', async (archived, sent) => {
    const prisma = setup(archived);
    await (new FollowUpOverdueProcessor(prisma, { recordInTx: jest.fn() } as any) as any).processJob(job('followup-overdue'));
    expect(prisma.followUp.update).toHaveBeenCalledWith({ where: { id: 'f-1' }, data: { status: 'OVERDUE' } });
    expect(prisma.notification.create).toHaveBeenCalledTimes(sent);
  });

  it('check-out alert to the Sales Head counts follow-ups of leads that are not archived', async () => {
    const prisma = setup(false);
    const listener = new EmployeeCheckoutListener(prisma, { get: () => 'Asia/Dubai' } as any, { add: jest.fn() } as any);
    await listener.handleEmployeeCheckedOut({ userId: 'u-1', employeeId: 'e-1', checkedOutAt: new Date() });
    expect(prisma.followUp.findMany.mock.calls[0][0].where.lead).toEqual({ assignedToUserId: 'u-1', isArchived: false });
  });
});
