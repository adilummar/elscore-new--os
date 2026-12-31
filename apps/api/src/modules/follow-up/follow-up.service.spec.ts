import { getQueueToken } from '@nestjs/bullmq';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';

import { AuditService } from '../../common/audit/audit.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { QUEUES } from '../../common/queue/queue.constants';

import { FollowUpService } from './follow-up.service';

describe('FollowUpService', () => {
  let service: FollowUpService;
  let mockPrisma: any;
  let mockAudit: any;
  let mockIdGen: any;
  let mockQueue: any;
  let mockConfig: any;

  beforeEach(async () => {
    mockPrisma = {
      lead: { findUnique: jest.fn(), update: jest.fn() },
      user: { findMany: jest.fn() },
      followUp: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn() },
      followUpRescheduleHistory: { create: jest.fn() },
      leadStatusHistory: { create: jest.fn() },
      $transaction: jest.fn((cb) => cb(mockPrisma)),
    };
    mockAudit = { recordInTx: jest.fn() };
    mockIdGen = { nextIdInTx: jest.fn().mockResolvedValue('FUP-0001') };
    mockQueue = { add: jest.fn(), getJob: jest.fn() };
    mockConfig = { get: jest.fn().mockReturnValue('Asia/Kolkata') };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FollowUpService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: IdGeneratorService, useValue: mockIdGen },
        { provide: ConfigService, useValue: mockConfig },
        { provide: getQueueToken(QUEUES.DEADLINE_MONITOR), useValue: mockQueue },
      ],
    }).compile();

    service = module.get<FollowUpService>(FollowUpService);
  });

  describe('create', () => {
    it('creates follow-up successfully if no active exists', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'user1', isArchived: false });
      mockPrisma.followUp.findFirst.mockResolvedValue(null);
      mockPrisma.followUp.create.mockResolvedValue({ id: 'fup1', status: 'SCHEDULED', scheduledAt: new Date(Date.now() + 1200000) });

      const res = await service.create('lead1', { scheduledAt: new Date(Date.now() + 1200000).toISOString() }, 'user1', false);
      expect(res.id).toBe('fup1');
      expect(mockPrisma.followUp.create).toHaveBeenCalled();
      expect(mockQueue.add).toHaveBeenCalledTimes(2); // reminder & overdue jobs
    });

    it('throws Forbidden if not lead owner', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'owner1' });
      await expect(service.create('lead1', { scheduledAt: '2026-01-01T10:00:00Z' }, 'other_user', false)).rejects.toThrow(ForbiddenException);
    });

    it('throws Conflict if active follow-up already exists', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'user1', isArchived: false });
      mockPrisma.followUp.findFirst.mockResolvedValue({ id: 'fup1', status: 'SCHEDULED', businessId: 'FUP-001' });

      await expect(service.create('lead1', { scheduledAt: '2026-01-01T10:00:00Z' }, 'user1', false)).rejects.toThrow(ConflictException);
    });
  });

  describe('complete', () => {
    it('completes follow-up and unsets requiresFollowUp if no next FUP', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'user1' });
      mockPrisma.followUp.findFirst.mockResolvedValueOnce({ id: 'fup1', status: 'SCHEDULED', leadId: 'lead1' }); // access check
      mockPrisma.followUp.findFirst.mockResolvedValueOnce(null); // other active check
      mockPrisma.followUp.update.mockResolvedValue({ id: 'fup1', status: 'COMPLETED' });

      await service.complete('lead1', 'fup1', { remarks: 'Completed notes' }, 'user1', false);

      expect(mockPrisma.followUp.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'COMPLETED' }) }));
      expect(mockPrisma.lead.update).toHaveBeenCalledWith(expect.objectContaining({ data: { requiresFollowUp: false } }));
    });
  });

  describe('a past date', () => {
    const PAST = 'already passed';
    const yesterday = () => new Date(Date.now() - 86_400_000).toISOString();
    const open = { id: 'fup1', leadId: 'lead1', status: 'OVERDUE', scheduledAt: new Date('2026-01-01T10:00:00Z'), classification: null };

    beforeEach(() => mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'user1', isArchived: false }));

    it('is refused for a new follow-up, on an earlier day or earlier today', async () => {
      mockPrisma.followUp.findFirst.mockResolvedValue(null);
      await expect(service.create('lead1', { scheduledAt: yesterday() }, 'user1', false)).rejects.toThrow(PAST);
      await expect(service.create('lead1', { scheduledAt: new Date(Date.now() - 3_600_000).toISOString() }, 'user1', false)).rejects.toThrow(PAST);
      expect(mockPrisma.followUp.create).not.toHaveBeenCalled();
    });

    it('is refused for the next follow-up, and the current one is not completed', async () => {
      mockPrisma.followUp.findFirst.mockResolvedValue(open);
      await expect(service.complete('lead1', 'fup1', { remarks: 'Called', nextFollowUpAt: yesterday(), nextFollowUpRemarks: 'Call' }, 'user1', false)).rejects.toThrow(PAST);
      expect(mockPrisma.followUp.update).not.toHaveBeenCalled();
    });

    it('is refused when rescheduling, but an old follow-up can be moved to a later time', async () => {
      mockPrisma.followUp.findFirst.mockResolvedValue(open);
      await expect(service.reschedule('lead1', 'fup1', { newScheduledAt: yesterday(), reason: 'Busy' }, 'user1', false)).rejects.toThrow(PAST);
      expect(mockPrisma.followUp.update).not.toHaveBeenCalled();
      const later = new Date(Date.now() + 3_600_000);
      mockPrisma.followUp.update.mockResolvedValue({ ...open, scheduledAt: later });
      await expect(service.reschedule('lead1', 'fup1', { newScheduledAt: later.toISOString(), reason: 'Busy' }, 'user1', false)).resolves.toMatchObject({ scheduledAt: later });
    });
  });

  describe('remove', () => {
    const scheduled = { id: 'fup1', businessId: 'FUP-0001', leadId: 'lead1', status: 'SCHEDULED', scheduledAt: new Date('2027-01-01T10:00:00Z'), classification: null, remarks: null, reminderJobId: 'r1', overdueJobId: 'o1' };

    it('deletes a scheduled follow-up, clears requiresFollowUp, audits and cancels jobs', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'user1' });
      mockPrisma.followUp.findFirst.mockResolvedValueOnce(scheduled).mockResolvedValueOnce(null);
      const remove = jest.fn();
      mockQueue.getJob.mockResolvedValue({ remove });

      await service.remove('lead1', 'fup1', 'user1', false);

      expect(mockPrisma.followUp.delete).toHaveBeenCalledWith({ where: { id: 'fup1' } });
      expect(mockPrisma.lead.update).toHaveBeenCalledWith({ where: { id: 'lead1' }, data: { requiresFollowUp: false } });
      expect(mockAudit.recordInTx).toHaveBeenCalledWith(mockPrisma, expect.objectContaining({ action: 'FOLLOW_UP_DELETED', entityId: 'fup1' }));
      await new Promise((resolve) => setImmediate(resolve));
      expect(mockQueue.getJob).toHaveBeenCalledWith('r1');
      expect(mockQueue.getJob).toHaveBeenCalledWith('o1');
    });

    it('keeps requiresFollowUp when another active follow-up remains', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'user1' });
      mockPrisma.followUp.findFirst.mockResolvedValueOnce(scheduled).mockResolvedValueOnce({ id: 'fup2' });

      await service.remove('lead1', 'fup1', 'user1', false);

      expect(mockPrisma.lead.update).not.toHaveBeenCalled();
    });

    it('refuses to delete a completed follow-up', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'user1' });
      mockPrisma.followUp.findFirst.mockResolvedValueOnce({ ...scheduled, status: 'COMPLETED' });

      await expect(service.remove('lead1', 'fup1', 'user1', false)).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.followUp.delete).not.toHaveBeenCalled();
    });

    it('refuses a counsellor who does not own the lead', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'owner' });

      await expect(service.remove('lead1', 'fup1', 'other', false)).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.followUp.delete).not.toHaveBeenCalled();
    });
  });

  describe('counsellor breakdown and owner filter', () => {
    it('counts follow-ups per counsellor', async () => {
      const past = new Date(Date.now() - 3600_000);
      const future = new Date(Date.now() + 3 * 86400_000);
      mockPrisma.followUp.findMany.mockResolvedValue([
        { status: 'SCHEDULED', scheduledAt: future, lead: { assignedToUserId: 'a' } },
        { status: 'OVERDUE', scheduledAt: past, lead: { assignedToUserId: 'a' } },
        { status: 'COMPLETED', scheduledAt: past, lead: { assignedToUserId: 'b' } },
        { status: 'SCHEDULED', scheduledAt: future, lead: { assignedToUserId: null } },
      ]);
      mockPrisma.user.findMany.mockResolvedValue([
        { id: 'a', email: 'a@x.com', employee: { firstName: 'Asha', lastName: 'K' } },
        { id: 'b', email: 'b@x.com', employee: null },
      ]);

      const res = await service.getCounsellorBreakdown();

      const asha = res.find((r) => r.userId === 'a')!;
      expect(asha).toMatchObject({ name: 'Asha K', today: 1, later: 1, overdue: 1, totalOpen: 2 });
      expect(res.find((r) => r.userId === 'b')).toMatchObject({ name: 'b@x.com', completedToday: 1, totalOpen: 0 });
      expect(res.find((r) => r.userId === null)).toMatchObject({ name: 'Unassigned', today: 0, later: 1 });
      expect(res[0].userId).toBe('a');
    });

    it('puts overdue and due today under Today, and only the days after under Later', async () => {
      mockPrisma.followUp.findMany.mockResolvedValue([]);
      await service.findAll('head', true, { view: 'today' });
      await service.findAll('head', true, { view: 'later' });
      const [today, later] = mockPrisma.followUp.findMany.mock.calls.slice(-2).map((c: any) => c[0].where);
      expect(today.scheduledAt.gte).toBeUndefined();
      expect(today.scheduledAt.lte.getTime()).toBeGreaterThan(Date.now());
      expect(today.status).toEqual({ in: ['SCHEDULED', 'OVERDUE'] });
      expect(later).toEqual({ lead: { isArchived: false }, scheduledAt: { gt: today.scheduledAt.lte }, status: 'SCHEDULED' });
    });

    it('scopes the summary to the chosen counsellor for a Sales Head', async () => {
      mockPrisma.followUp.count = jest.fn().mockResolvedValue(0);
      await service.getSummary('head', true, 'counsellor-a');
      expect(mockPrisma.followUp.count.mock.calls[0][0].where.lead).toEqual({ isArchived: false, assignedToUserId: 'counsellor-a' });
    });

    it('refuses a counsellor filtering the summary by someone else', async () => {
      await expect(service.getSummary('counsellor-a', false, 'counsellor-b')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('completion remarks', () => {
    it('stores completion notes separately and leaves the scheduling remarks untouched', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead1', assignedToUserId: 'user1' });
      mockPrisma.followUp.findFirst.mockResolvedValueOnce({ id: 'fup1', status: 'SCHEDULED', leadId: 'lead1', remarks: 'Call about fees' }).mockResolvedValueOnce(null);
      mockPrisma.followUp.update.mockResolvedValue({ id: 'fup1', status: 'COMPLETED' });

      await service.complete('lead1', 'fup1', { remarks: 'Parent agreed to a demo' }, 'user1', false);

      const data = mockPrisma.followUp.update.mock.calls[0][0].data;
      expect(data.completionRemarks).toBe('Parent agreed to a demo');
      expect(data).not.toHaveProperty('remarks');
    });
  });

  describe('cross-counsellor visibility', () => {
    it('denies follow-ups on another counsellor lead', async () => {
      mockPrisma.lead.findUnique.mockResolvedValue({ id: 'lead-b', assignedToUserId: 'counsellor-b', isArchived: false });
      mockPrisma.followUp.findMany.mockResolvedValue([]);

      await expect(service.findByLead('lead-b', 'counsellor-a', false, {})).rejects.toThrow(ForbiddenException);
      await expect(service.findAll('counsellor-a', false, { leadId: 'lead-b' })).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.followUp.findMany).not.toHaveBeenCalled();
    });

    it('scopes the follow-up list to the caller when they lack followup.read-all', async () => {
      mockPrisma.followUp.findMany.mockResolvedValue([]);
      await service.findAll('counsellor-a', false, {});
      expect(mockPrisma.followUp.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          lead: { isArchived: false, assignedToUserId: 'counsellor-a' },
        }),
      }));
    });

    it('lets a Sales Head list follow-ups without an owner filter', async () => {
      mockPrisma.followUp.findMany.mockResolvedValue([]);
      await service.findAll('sales-head', true, {});
      const where = mockPrisma.followUp.findMany.mock.calls[0][0].where;
      expect(where.lead).toEqual({ isArchived: false });
    });
  });

  describe('archived leads', () => {
    it.each([undefined, 'today', 'upcoming', 'overdue'] as const)('leaves their follow-ups out of the list (view %s)', async (view) => {
      mockPrisma.followUp.findMany.mockResolvedValue([]);
      await service.findAll('head', true, { view });
      await service.findAll('counsellor-a', false, { view });
      for (const [args] of mockPrisma.followUp.findMany.mock.calls) expect(args.where.lead.isArchived).toBe(false);
    });

    it('leaves them out of every count', async () => {
      mockPrisma.followUp.count = jest.fn().mockResolvedValue(0);
      mockPrisma.followUp.findMany.mockResolvedValue([]);
      await service.getSummary('counsellor-a', false);
      await service.getSummary('head', true);
      await service.getCounsellorBreakdown();
      expect(mockPrisma.followUp.count).toHaveBeenCalledTimes(8);
      for (const [args] of mockPrisma.followUp.count.mock.calls) expect(args.where.lead.isArchived).toBe(false);
      expect(mockPrisma.followUp.findMany.mock.calls[0][0].where.lead).toEqual({ isArchived: false });
    });
  });
});
