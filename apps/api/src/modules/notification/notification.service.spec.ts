import { NotFoundException } from '@nestjs/common';

import { NotificationService } from './notification.service';

function build(o: { updated?: number; exists?: boolean } = {}) {
  const prisma: any = {
    notification: {
      findMany: jest.fn().mockResolvedValue([{ id: 'n1' }]),
      count: jest.fn().mockResolvedValue(3),
      updateMany: jest.fn().mockResolvedValue({ count: o.updated ?? 1 }),
      findFirst: jest.fn().mockResolvedValue(o.exists ? { id: 'n1' } : null),
    },
  };
  return { svc: new NotificationService(prisma), prisma };
}

describe('NotificationService', () => {
  it('lists only the caller\'s notifications', async () => {
    const { svc, prisma } = build();
    const r = await svc.list('u1', { unreadOnly: true, limit: 500 });
    expect(prisma.notification.findMany.mock.calls[0][0]).toMatchObject({ where: { recipientUserId: 'u1', readAt: null }, take: 100 });
    expect(r.unread).toBe(3);
  });
  it('marks read only for the recipient', async () => {
    const { svc, prisma } = build();
    await svc.markRead('u1', 'n1');
    expect(prisma.notification.updateMany.mock.calls[0][0].where).toEqual({ id: 'n1', recipientUserId: 'u1', readAt: null });
  });
  it('404s for someone else\'s or missing notification, but not when already read', async () => {
    await expect(build({ updated: 0, exists: false }).svc.markRead('u1', 'n1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(build({ updated: 0, exists: true }).svc.markRead('u1', 'n1')).resolves.toEqual({ id: 'n1', read: true });
  });
  it('marks all of the caller\'s unread notifications', async () => {
    const { svc, prisma } = build({ updated: 4 });
    expect(await svc.markAllRead('u1')).toEqual({ updated: 4 });
    expect(prisma.notification.updateMany.mock.calls[0][0].where).toEqual({ recipientUserId: 'u1', readAt: null });
  });
});

describe('inbox', () => {
  const now = new Date('2026-12-29T08:00:00Z');
  const row = (id: string, type: string, entityId: string, o: any = {}) => ({ id, type, entityId, entityType: null, action: `/x/${id}`, message: 'm', readAt: null, createdAt: new Date(now.getTime() - 3_600_000), ...o });
  function inboxWith(rows: any[], open: Record<string, string[]>, unreadUpdates = 0) {
    const find = (key: string) => ({ findMany: jest.fn(async () => (open[key] ?? []).map((id) => ({ id }))) });
    const prisma: any = {
      notification: { findMany: jest.fn().mockResolvedValueOnce(rows).mockImplementation(async ({ where }: any) => rows.filter((r) => !where.id.notIn.includes(r.id))), count: jest.fn().mockResolvedValue(unreadUpdates) },
      lead: find('lead'), followUp: find('followUp'), demo: find('demo'), mentoringClassSession: find('class'), employeeLeaveRequest: find('leave'),
    };
    return { prisma, svc: new NotificationService(prisma) };
  }

  it('keeps work in To do until it is done, and does not count finished work as unread', async () => {
    const { svc } = inboxWith([row('n1', 'LEAD_NEW', 'l1'), row('n2', 'LEAD_NEW', 'l2'), row('n3', 'LEAVE_REQUESTED', 'r1', { readAt: now })], { lead: ['l1'], leave: ['r1'] }, 4);
    const r = await svc.inbox('u1', {}, now);
    expect(r.todo.map((n) => n.id)).toEqual(['n1', 'n3']);
    expect(r.updates.map((n) => [n.id, n.done])).toEqual([['n2', true]]);
    expect(r.unread).toBe(1 + 4);
  });
  it('shows one entry for one piece of work, the newest', async () => {
    const { svc } = inboxWith([row('late', 'FOLLOWUP_OVERDUE', 'f1'), row('soon', 'FOLLOWUP_REMINDER', 'f1')], { followUp: ['f1'] });
    expect((await svc.inbox('u1', {}, now)).todo.map((n) => n.id)).toEqual(['late']);
  });
  it('a missing class update is work; a class reminder is not, and stops counting after a day', async () => {
    const { svc } = inboxWith([
      row('due', 'MENTORING_REMINDER', 'c1', { message: 'Class update pending: Maths.', action: null }),
      row('fresh', 'MENTORING_REMINDER', 'c2', { message: 'Your class starts soon', action: null }),
      row('old', 'MENTORING_REMINDER', 'c3', { message: 'Your class starts soon', createdAt: new Date('2026-12-01') }),
    ], { class: ['c1'] });
    const r = await svc.inbox('u1', {}, now);
    expect(r.todo).toEqual([expect.objectContaining({ id: 'due', action: '/tutor-portal' })]);
    expect(r.unread).toBe(2);
  });
  it('refuses a wrong date', async () => {
    await expect(inboxWith([], {}).svc.inbox('u1', { before: 'x' })).rejects.toThrow('before must be a date');
  });
});
