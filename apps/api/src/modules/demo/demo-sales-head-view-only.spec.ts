import { ForbiddenException } from '@nestjs/common';

import { DemoService } from './demo.service';

/** The Sales Head views demos but never changes one (owner decision 2026-12-28). */
describe('Sales Head demo access is view only', () => {
  const REFUSED = 'Sales Head can view demos but not change them.';
  const user = { id: 'u-1', email: 'u@example.com' } as any;
  const future = new Date(Date.now() + 86_400_000).toISOString();

  function setup(roles: string[], permissions = ['demo.manage_team', 'demo.manage_all', 'demo.assign_tutor', 'lead.read-all']) {
    const prisma: any = {
      $transaction: jest.fn().mockRejectedValue(new Error('reached the database')),
      userRole: { findMany: jest.fn().mockResolvedValue(roles.map((code) => ({ role: { code } }))) },
    };
    const rbac = { getPermissionsForUser: jest.fn().mockResolvedValue(new Set(permissions)) };
    const service = new DemoService(prisma, {} as any, {} as any, rbac as any, {} as any);
    return { service, prisma };
  }

  const changes: [string, (s: DemoService) => Promise<unknown>][] = [
    ['reschedule', (s) => s.rescheduleDemo('d', { scheduledAt: future, durationMinutes: 60 } as any, user)],
    ['edit', (s) => s.editDemo('d', {} as any, user)],
    ['assign tutor', (s) => s.assignTutor('d', {} as any, user)],
    ['complete', (s) => s.completeDemo('d', {} as any, user)],
    ['correct the report', (s) => s.updateReport('d', {} as any, user)],
    ['cancel', (s) => s.cancelDemo('d', {} as any, user)],
    ['no-show', (s) => s.markNoShow('d', {} as any, user)],
    ['review an exception', (s) => s.reviewSessionException('e', {} as any, user)],
    ['preparation', (s) => s.savePreparation('d', {} as any, user)],
    ['meeting link', (s) => s.recordMeetingLink('d', {} as any, user)],
    ['WhatsApp share', (s) => s.recordWhatsAppOutreach('d', user)],
    ['confirm parent', (s) => s.confirmParentMeeting('d', {} as any, user)],
    ['reassign coordinator', (s) => s.reassignCoordinator('d', {} as any, user)],
  ];

  it.each(changes)('refuses: %s', async (_name, change) => {
    const { service, prisma } = setup(['SALES_HEAD']);
    const attempt = change(service);
    await expect(attempt).rejects.toThrow(ForbiddenException);
    await expect(attempt).rejects.toThrow(REFUSED);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([['CEO'], ['DEMO_HEAD'], ['DEMO_ADMIN'], ['DEMO_COORDINATOR']])('does not stop a Sales Head who is also %s', async (role) => {
    const { service } = setup(['SALES_HEAD', role]);
    await expect(service.cancelDemo('d', {} as any, user)).rejects.toThrow('reached the database');
  });

  it('does not stop the Demo Head or a Sales Counsellor at this check', async () => {
    for (const role of ['DEMO_HEAD', 'SALES_COUNSELLOR']) {
      await expect(setup([role]).service.cancelDemo('d', {} as any, user)).rejects.toThrow('reached the database');
    }
  });

  it('still sees every demo', async () => {
    const { service } = setup(['SALES_HEAD']);
    expect(await service.buildDemoVisibilityWhere(await service.getDemoActorContext('u-1'), 'u-1')).toEqual({});
  });
});
