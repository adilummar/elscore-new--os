import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { HiringFollowUpService, dayBounds, reminderTime } from './hiring-follow-up.service';

const soon = () => new Date(Date.now() + 86_400_000).toISOString();
const lead = { id: 'lead-1', businessId: 'TL-1', firstName: 'Asha', lastName: 'Rao', phone: '1', deletedAt: null };
const fu = (o: any = {}) => ({
  id: 'f1', tutorLeadId: 'lead-1', assignedToUserId: 'u-a', createdByUserId: 'u-a', scheduledAt: new Date('2026-12-20T10:00:00Z'),
  purpose: 'Ask about CV', status: 'SCHEDULED', reminderSentAt: null, tutorLead: lead, ...o,
});

function build(o: { followUp?: any; readAll?: boolean; cas?: number; assignable?: boolean; due?: any[] } = {}) {
  const tx: any = {
    tutorLeadFollowUp: {
      create: jest.fn().mockImplementation((a: any) => Promise.resolve({ id: 'f-new', ...a.data })),
      updateMany: jest.fn().mockResolvedValue({ count: o.cas ?? 1 }),
    },
    tutorLeadFollowUpHistory: { create: jest.fn() },
    notification: { create: jest.fn() },
  };
  const prisma: any = {
    tutorLead: { findFirst: jest.fn().mockResolvedValue({ id: 'lead-1' }) },
    tutorLeadFollowUp: {
      findUnique: jest.fn().mockResolvedValue(o.followUp === undefined ? fu() : o.followUp),
      findMany: jest.fn().mockResolvedValue(o.due ?? []),
      count: jest.fn().mockResolvedValue(2),
    },
    user: { findFirst: jest.fn().mockResolvedValue(o.assignable === false ? null : { id: 'u-b' }) },
    $transaction: jest.fn((fn: any) => Promise.resolve(fn(tx))),
  };
  const audit: any = { recordInTx: jest.fn() };
  const rbac: any = { hasPermissions: jest.fn().mockResolvedValue(!!o.readAll) };
  const config: any = { get: () => 'Asia/Dubai' };
  return { svc: new HiringFollowUpService(prisma, audit, rbac, config), prisma, tx, audit };
}

describe('HiringFollowUpService', () => {
  it('schedules a follow-up for yourself by default, audited', async () => {
    const { svc, tx, audit } = build();
    const at = soon();
    await svc.schedule('lead-1', { scheduledAt: at, purpose: ' Ask for the CV ' }, 'u-a');
    expect(tx.tutorLeadFollowUp.create).toHaveBeenCalledWith({
      data: { tutorLeadId: 'lead-1', assignedToUserId: 'u-a', scheduledAt: new Date(at), purpose: 'Ask for the CV', createdByUserId: 'u-a' },
    });
    expect(audit.recordInTx).toHaveBeenCalledWith(tx, expect.objectContaining({ action: 'TUTOR_FOLLOW_UP_SCHEDULED', metadata: { source: 'MANUAL' } }));
  });

  it('refuses a past time, an unknown candidate and a non-Hiring assignee', async () => {
    await expect(build().svc.schedule('lead-1', { scheduledAt: '2020-01-01T00:00:00Z' }, 'u-a')).rejects.toThrow(BadRequestException);
    const missing = build();
    missing.prisma.tutorLead.findFirst.mockResolvedValue(null);
    await expect(missing.svc.schedule('lead-1', { scheduledAt: soon() }, 'u-a')).rejects.toThrow(NotFoundException);
    await expect(build({ assignable: false }).svc.schedule('lead-1', { scheduledAt: soon(), assignedToUserId: '7b0e8a52-0000-4000-8000-000000000000' }, 'u-a'))
      .rejects.toThrow(BadRequestException);
  });

  it('completes with the outcome and can schedule the next one for the same person', async () => {
    const { svc, tx } = build();
    const next = soon();
    const r = await svc.complete('f1', { outcome: 'Sent the CV', nextFollowUpAt: next, nextPurpose: 'Book the demo' }, 'u-a');
    expect(tx.tutorLeadFollowUp.updateMany).toHaveBeenCalledWith({
      where: { id: 'f1', status: 'SCHEDULED' },
      data: expect.objectContaining({ status: 'COMPLETED', outcome: 'Sent the CV', completedByUserId: 'u-a' }),
    });
    expect(tx.tutorLeadFollowUp.create).toHaveBeenCalledWith({ data: expect.objectContaining({ assignedToUserId: 'u-a', scheduledAt: new Date(next), purpose: 'Book the demo' }) });
    expect(r.nextFollowUp).toEqual(expect.objectContaining({ id: 'f-new' }));
  });

  it('only the assignee, the scheduler or the Tutor Head can change it, and only while open', async () => {
    await expect(build().svc.complete('f1', { outcome: 'Done' }, 'u-x')).rejects.toThrow(ForbiddenException);
    await expect(build({ readAll: true }).svc.complete('f1', { outcome: 'Done' }, 'u-x')).resolves.toEqual(expect.objectContaining({ status: 'COMPLETED' }));
    await expect(build({ followUp: fu({ status: 'COMPLETED' }) }).svc.cancel('f1', { reason: 'No need' }, 'u-a')).rejects.toThrow(BadRequestException);
    await expect(build({ cas: 0 }).svc.complete('f1', { outcome: 'Done' }, 'u-a')).rejects.toThrow(ConflictException);
  });

  it('reschedule keeps the earlier time and reason, and re-arms the reminder', async () => {
    const { svc, tx } = build();
    const at = soon();
    await svc.reschedule('f1', { scheduledAt: at, reason: 'Candidate asked for tomorrow' }, 'u-a');
    expect(tx.tutorLeadFollowUp.updateMany).toHaveBeenCalledWith({
      where: { id: 'f1', status: 'SCHEDULED', scheduledAt: new Date('2026-12-20T10:00:00Z') },
      data: { scheduledAt: new Date(at), assignedToUserId: 'u-a', reminderSentAt: null },
    });
    expect(tx.tutorLeadFollowUpHistory.create).toHaveBeenCalledWith({ data: expect.objectContaining({ previousScheduledAt: new Date('2026-12-20T10:00:00Z'), reason: 'Candidate asked for tomorrow' }) });
  });

  it('cancel records the reason', async () => {
    const { svc, tx } = build();
    await svc.cancel('f1', { reason: 'Candidate withdrew' }, 'u-a');
    expect(tx.tutorLeadFollowUp.updateMany).toHaveBeenCalledWith({ where: { id: 'f1', status: 'SCHEDULED' }, data: expect.objectContaining({ status: 'CANCELLED', outcome: 'Candidate withdrew' }) });
  });

  it('lists only your own unless you may see everyone', async () => {
    const mine = build();
    await mine.svc.list({ view: 'OVERDUE', scope: 'all' }, 'u-a');
    expect(mine.prisma.tutorLeadFollowUp.findMany.mock.calls[0][0].where).toEqual(expect.objectContaining({ assignedToUserId: 'u-a', status: 'SCHEDULED' }));
    const head = build({ readAll: true });
    const r = await head.svc.list({ view: 'DONE', scope: 'all' }, 'u-h');
    expect(head.prisma.tutorLeadFollowUp.findMany.mock.calls[0][0].where.assignedToUserId).toBeUndefined();
    expect(r.scope).toBe('all');
  });

  it('sends one due reminder to the assignee', async () => {
    const now = new Date('2026-12-20T09:55:00Z');
    const { svc, tx } = build({ due: [fu()] });
    await expect(svc.notifyDue(now)).resolves.toEqual({ reminded: 1 });
    expect(tx.notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      recipientUserId: 'u-a', type: 'TUTOR_FOLLOW_UP_DUE', action: '/tutor-hr/hiring/candidates/lead-1',
      message: 'Follow-up with Asha Rao (TL-1) is due at Sun 20 Dec, 2:00 PM. Ask about CV',
    }) });
    const raced = build({ due: [fu()], cas: 0 });
    await expect(raced.svc.notifyDue(now)).resolves.toEqual({ reminded: 0 });
    expect(raced.tx.notification.create).not.toHaveBeenCalled();
  });
});

describe('dayBounds and reminderTime', () => {
  it('uses the business day in Dubai', () => {
    const { start, end } = dayBounds(new Date('2026-12-20T21:30:00Z'), 'Asia/Dubai'); // 1:30 AM on the 21st in Dubai
    expect(start.toISOString()).toBe('2026-12-20T20:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-21T19:59:59.999Z');
    expect(reminderTime(new Date('2026-12-20T20:00:00Z'), 'Asia/Dubai')).toBe('Mon 21 Dec, 12:00 AM');
  });
});
