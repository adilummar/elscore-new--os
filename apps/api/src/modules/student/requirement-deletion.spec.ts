import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { AuditService } from '../../common/audit/audit.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { PrismaService } from '../../common/prisma/prisma.service';

import { MentoringHandoverService } from '../mentoring/mentoring-handover.service';

import { StudentService } from './student.service';

describe('StudentService.deleteRequirement', () => {
  let service: StudentService;
  let mockPrisma: any;
  let mockAudit: any;
  let mockHandover: { assertStudentEditableBySales: jest.Mock };
  const requirement = { id: 'req-1', studentId: 'student-1', student: { leadId: 'lead-1' } };

  beforeEach(async () => {
    mockPrisma = {
      lead: { findUnique: jest.fn().mockResolvedValue({ assignedToUserId: 'counsellor-1' }) },
      requirement: { findUnique: jest.fn().mockResolvedValue(requirement), delete: jest.fn().mockResolvedValue({}) },
      demo: { count: jest.fn().mockResolvedValue(0) },
      $executeRaw: jest.fn(),
      $transaction: jest.fn((cb: (tx: unknown) => unknown) => cb(mockPrisma)),
    };
    mockAudit = { recordInTx: jest.fn() };
    mockHandover = { assertStudentEditableBySales: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StudentService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: mockAudit },
        { provide: IdGeneratorService, useValue: {} },
        { provide: MentoringHandoverService, useValue: mockHandover },
      ],
    }).compile();
    service = module.get(StudentService);
  });

  it('deletes an unused requirement and audits it', async () => {
    await service.deleteRequirement('req-1', 'counsellor-1', false);
    expect(mockPrisma.requirement.delete).toHaveBeenCalledWith({ where: { id: 'req-1' } });
    expect(mockAudit.recordInTx).toHaveBeenCalledWith(
      mockPrisma,
      expect.objectContaining({ entityType: 'Requirement', action: 'DELETE', entityId: 'req-1' }),
    );
  });

  it('blocks deletion when demos reference the requirement', async () => {
    mockPrisma.demo.count.mockResolvedValue(2);
    await expect(service.deleteRequirement('req-1', 'counsellor-1', false)).rejects.toBeInstanceOf(ConflictException);
    expect(mockPrisma.requirement.delete).not.toHaveBeenCalled();
  });

  it('returns not found for an unknown requirement', async () => {
    mockPrisma.requirement.findUnique.mockResolvedValue(null);
    await expect(service.deleteRequirement('nope', 'counsellor-1', false)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses to remove a subject once the student is handed over to Mentoring', async () => {
    mockHandover.assertStudentEditableBySales.mockRejectedValue(new ForbiddenException('handed over to Mentoring'));
    await expect(service.deleteRequirement('req-1', 'counsellor-1', false)).rejects.toThrow('handed over to Mentoring');
    expect(mockHandover.assertStudentEditableBySales).toHaveBeenCalledWith(mockPrisma, 'student-1');
    expect(mockPrisma.requirement.delete).not.toHaveBeenCalled();
  });

  it('refuses a counsellor who does not own the lead', async () => {
    await expect(service.deleteRequirement('req-1', 'someone-else', false)).rejects.toBeInstanceOf(ForbiddenException);
    expect(mockPrisma.requirement.delete).not.toHaveBeenCalled();
  });
});
