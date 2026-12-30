import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';

import { PricingService } from './pricing.service';

describe('PricingService grade-range lookup', () => {
  let service: PricingService;

  const slabs = [
    { id: 'slab-1', curriculumId: 'cbse', currency: 'AED', isActive: true, gradeFrom: 2, gradeTo: 6, hourlyRate: 11 },
  ];
  let exceptionalRates: any[] = [];

  const matchesSlab = (where: any) =>
    slabs.find(
      (slab) =>
        slab.curriculumId === where.curriculumId &&
        slab.currency === where.currency &&
        slab.isActive === where.isActive &&
        slab.gradeFrom <= where.gradeFrom.lte &&
        slab.gradeTo >= where.gradeTo.gte,
    );

  const mockPrisma: any = {
    exceptionalSubjectRate: {
      findMany: jest.fn(async ({ where }: any) =>
        exceptionalRates.filter(
          (r) =>
            r.subjectId === where.subjectId &&
            r.isActive === where.isActive &&
            where.OR.some((c: any) => c.gradeId === r.gradeId),
        ),
      ),
    },
    pricingSlab: {
      findFirst: jest.fn(async ({ where }: any) => matchesSlab(where) ?? null),
    },
  };

  beforeEach(async () => {
    exceptionalRates = [];
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PricingService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: { recordInTx: jest.fn() } },
      ],
    }).compile();
    service = module.get(PricingService);
  });

  it('never prices an INR quotation from the AED list', async () => {
    await expect(service.resolveHourlyRate('cbse', 6, 'economics', 'g6', undefined, 'INR')).rejects.toThrow(/There is no INR price/);
    expect(mockPrisma.exceptionalSubjectRate.findMany.mock.calls.at(-1)[0].where.currency).toBe('INR');
  });

  it('matches Grade 5 (sortOrder 6) to the CBSE Grade 1–5 slab at AED 11', async () => {
    await expect(service.resolveHourlyRate('cbse', 6, 'economics', 'g6')).resolves.toEqual({
      rate: 11,
      source: 'SLAB',
    });
  });

  it('matches Grade 4 (sortOrder 5) to the same slab', async () => {
    await expect(service.resolveHourlyRate('cbse', 5, 'economics', 'g5')).resolves.toEqual({
      rate: 11,
      source: 'SLAB',
    });
  });

  it('does not match Kindergarten (sortOrder 1)', async () => {
    await expect(service.resolveHourlyRate('cbse', 1, 'economics', 'g1')).rejects.toThrow(NotFoundException);
  });

  it('does not match Grade 6 (sortOrder 7)', async () => {
    await expect(service.resolveHourlyRate('cbse', 7, 'economics', 'g7')).rejects.toThrow(NotFoundException);
  });

  it('uses an active exceptional subject rate before the general slab', async () => {
    exceptionalRates = [{ subjectId: 'economics', gradeId: null, isActive: true, hourlyRate: 14 }];
    await expect(service.resolveHourlyRate('cbse', 6, 'economics', 'g6')).resolves.toEqual({
      rate: 14,
      source: 'EXCEPTIONAL_SUBJECT',
    });
  });

  it('prefers the exact-grade exceptional rate over the all-grades rate', async () => {
    exceptionalRates = [
      { subjectId: 'economics', gradeId: null, isActive: true, hourlyRate: 14 },
      { subjectId: 'economics', gradeId: 'g6', isActive: true, hourlyRate: 20 },
    ];
    await expect(service.resolveHourlyRate('cbse', 6, 'economics', 'g6')).resolves.toEqual({
      rate: 20,
      source: 'EXCEPTIONAL_SUBJECT',
    });
    await expect(service.resolveHourlyRate('cbse', 5, 'economics', 'g5')).resolves.toEqual({
      rate: 14,
      source: 'EXCEPTIONAL_SUBJECT',
    });
  });

  it('does not apply an exceptional rate set for a different grade', async () => {
    exceptionalRates = [{ subjectId: 'economics', gradeId: 'g6', isActive: true, hourlyRate: 20 }];
    await expect(service.resolveHourlyRate('cbse', 5, 'economics', 'g5')).resolves.toEqual({
      rate: 11,
      source: 'SLAB',
    });
  });

  it('uses the general slab when no exceptional rate exists', async () => {
    await expect(service.resolveHourlyRate('cbse', 6, 'economics', 'g6')).resolves.toEqual({
      rate: 11,
      source: 'SLAB',
    });
  });

  it('rejects a reversed grade range', async () => {
    await expect(
      service.createPricingSlab({ curriculumId: 'cbse', gradeFrom: 6, gradeTo: 2, hourlyRate: 11 }, 'user-1'),
    ).rejects.toThrow(BadRequestException);
  });
});
