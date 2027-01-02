import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';

import { AuditService } from '../../common/audit/audit.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthorizationService } from '../../common/rbac/authorization.service';
import { MentoringHandoverService } from '../mentoring/mentoring-handover.service';
import { QuotationPaymentService } from '../finance/income/quotation-payment.service';
import { AlertsService } from '../notification/alerts.service';
import { PricingService } from '../pricing/pricing.service';

import { QuotationService } from './quotation.service';

const testUser = (id: string) => ({ id, email: `${id}@crm-test.com` });

describe('QuotationService', () => {
  let service: QuotationService;

  const mockPrisma: any = {
    $transaction: jest.fn((cb: any) => cb(mockPrisma)),
    $executeRaw: jest.fn().mockResolvedValue(1),
    student: {
      findUnique: jest.fn(),
    },
    financeSetting: {
      findUnique: jest.fn(),
    },
    quotation: {
      create: jest.fn(),
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    invoice: { findMany: jest.fn().mockResolvedValue([]) },
    enrollmentHandover: { findMany: jest.fn().mockResolvedValue([]) },
    requirement: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    mentoringActivation: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
  };

  const mockHandover = {
    isPastFirstSale: jest.fn().mockResolvedValue(false),
  };

  const mockAlerts = {
    safely: jest.fn((_what: string, fn: () => Promise<unknown>) => fn()),
    deliver: jest.fn().mockResolvedValue(1),
    usersWithRole: jest.fn((code: string) => Promise.resolve(code === 'SALES_HEAD' ? ['head'] : ['ceo'])),
  };
  const mockPayments = { send: jest.fn(), withdraw: jest.fn() };
  const payment = { amountReceived: '600.00', paymentDate: '2026-12-22', paymentMethod: 'UPI', receivedInto: 'BANK' as const, transactionReference: 'TX-1' };

  const mockPricingService = {
    resolveHourlyRate: jest.fn(),
    getFinanceSetting: jest.fn((currency: string) => mockPrisma.financeSetting.findUnique({ where: { code: currency } })),
    currencyForPhone: jest.fn().mockResolvedValue('AED'),
  };

  const mockAuthzService = {
    hasPermissions: jest.fn().mockResolvedValue(true),
  };

  const mockIdGenerator = {
    nextIdInTx: jest.fn().mockResolvedValue('QUO-0001'),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockAuthzService.hasPermissions.mockResolvedValue(true);
    mockIdGenerator.nextIdInTx.mockResolvedValue('QUO-0001');
    mockHandover.isPastFirstSale.mockResolvedValue(false);
    mockPrisma.requirement.findMany.mockResolvedValue([]);
    mockPrisma.enrollmentHandover.findMany.mockResolvedValue([]);
    mockPrisma.quotation.count.mockResolvedValue(0);
    mockPrisma.quotation.findMany.mockResolvedValue([]);
    mockPrisma.mentoringActivation.findFirst.mockResolvedValue(null);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        QuotationService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AuditService, useValue: { recordInTx: jest.fn() } },
        { provide: IdGeneratorService, useValue: mockIdGenerator },
        { provide: PricingService, useValue: mockPricingService },
        { provide: AuthorizationService, useValue: mockAuthzService },
        { provide: MentoringHandoverService, useValue: mockHandover },
        { provide: QuotationPaymentService, useValue: mockPayments },
        { provide: AlertsService, useValue: mockAlerts },
      ],
    }).compile();

    service = module.get<QuotationService>(QuotationService);
  });

  const setupMockStudent = (
    leadStatus: string,
    extra: {
      firstName?: string;
      lastName?: string;
      primaryPhone?: string;
      requirements?: any[];
      studentFirstName?: string;
      studentLastName?: string;
    } = {},
  ) => {
    mockPrisma.student.findUnique.mockResolvedValue({
      id: 's1',
      leadId: 'lead-1',
      firstName: extra.studentFirstName ?? 'Jane',
      lastName: extra.studentLastName ?? 'Doe',
      curriculumId: 'student-curriculum',
      gradeId: 'student-grade',
      grade: { name: 'Grade 12', sortOrder: 13 },
      lead: {
        assignedToUserId: 'u1',
        status: leadStatus,
        firstName: extra.firstName ?? 'John',
        lastName: extra.lastName ?? 'Doe',
        primaryPhone: extra.primaryPhone ?? '0501234567',
      },
      requirements: extra.requirements ?? [
        {
          subjectId: 'subj1',
          curriculumId: 'c1',
          gradeId: 'grade1',
          monthlyHours: 10,
          subject: { name: 'Math' },
          curriculum: { name: 'CBSE' },
          grade: { name: 'Grade 5', sortOrder: 6 },
        },
      ],
    });
    mockPrisma.financeSetting.findUnique.mockResolvedValue({
      code: 'DEFAULT',
      registrationFee: 100,
      currency: 'AED',
      accountHolderName: 'Test Holder',
      bankName: 'Test Bank',
      accountNumber: '123456',
      iban: 'AE000000000000000000001',
    });
    mockPrisma.quotation.create.mockImplementation((args: any) => ({
      ...args.data,
      lineItems: args.data.lineItems?.create ?? [],
    }));
    mockPricingService.resolveHourlyRate.mockResolvedValue({ rate: 50, source: 'SLAB' });
  };

  it('TEST 1: should generate quotation when Lead.status = DEMO_COMPLETED', async () => {
    setupMockStudent('DEMO_COMPLETED');
    const result: any = await service.generateQuotation({ studentId: 's1' }, testUser('u1'));
    expect(result.normalMonthlyTotal).toBeDefined();
    expect(result.quotationNumber).toBe('QUO-0001');
  });

  describe('leaving a subject out', () => {
    const req = (id: string, name: string, monthlyHours: number | null, gradeId = 'grade1') => ({
      subjectId: id, curriculumId: 'c1', gradeId, monthlyHours, subject: { name }, curriculum: { name: 'CBSE' }, grade: { name: gradeId, sortOrder: 6 },
    });

    it('prices and saves only the subjects that are kept, and does not touch the student', async () => {
      setupMockStudent('DEMO_COMPLETED', { requirements: [req('subj1', 'Math', 10), req('subj2', 'Hindi', 8)] });
      const result: any = await service.generateQuotation({ studentId: 's1', excludedSubjectIds: ['subj2'] }, testUser('u1'));
      expect(result.lineItems.map((l: any) => l.subjectName)).toEqual(['Math']);
      expect(result.normalMonthlyTotal).toBe(500);
      expect(result.totalAmountDue).toBe(600);
      expect(mockPrisma.requirement.updateMany).not.toHaveBeenCalled();
    });

    it('does not ask for the hours or grade of a subject that is left out', async () => {
      setupMockStudent('DEMO_COMPLETED', { requirements: [req('subj1', 'Math', 10), req('subj2', 'Hindi', null, 'grade2')] });
      const preview: any = await service.previewQuotation({ studentId: 's1', excludedSubjectIds: ['subj2'] }, testUser('u1'));
      expect(preview.lineItems).toHaveLength(1);
    });

    it('needs at least one subject', async () => {
      setupMockStudent('DEMO_COMPLETED');
      await expect(service.generateQuotation({ studentId: 's1', excludedSubjectIds: ['subj1'] }, testUser('u1'))).rejects.toThrow('Keep at least one subject in the quotation.');
    });
  });

  it('TEST 5: should reject when Lead.status = CONTACTED', async () => {
    setupMockStudent('CONTACTED');
    await expect(service.generateQuotation({ studentId: 's1' }, testUser('u1'))).rejects.toThrow(BadRequestException);
  });

  it('TEST 6: should generate quotation when Lead.status = NEGOTIATION', async () => {
    setupMockStudent('NEGOTIATION');
    const result: any = await service.generateQuotation({ studentId: 's1' }, testUser('u1'));
    expect(result.quotationNumber).toBe('QUO-0001');
  });

  it('TEST 7: should generate quotation when Lead.status = ENROLLED', async () => {
    setupMockStudent('ENROLLED');
    const result: any = await service.generateQuotation({ studentId: 's1' }, testUser('u1'));
    expect(result.quotationNumber).toBe('QUO-0001');
  });

  it('TEST 7b: should reject when Lead.status = DEMO_BOOKED, PAID or NOT_INTERESTED', async () => {
    for (const status of ['DEMO_BOOKED', 'PAID', 'NOT_INTERESTED']) {
      setupMockStudent(status);
      await expect(service.generateQuotation({ studentId: 's1' }, testUser('u1'))).rejects.toThrow(BadRequestException);
    }
  });

  it('TEST 7c: a child with a completed demo gets a quotation at any open stage, never on a closed lead (owner decision 2026-12-28)', async () => {
    const withDemo = async (status: string) => {
      setupMockStudent(status);
      const student = await mockPrisma.student.findUnique({});
      mockPrisma.student.findUnique.mockResolvedValue({ ...student, demos: [{ id: 'd1' }] });
      return service.generateQuotation({ studentId: 's1' }, testUser('u1'));
    };
    for (const status of ['NEW', 'CONTACTED', 'INTERESTED', 'DEMO_BOOKED', 'NURTURE', 'NO_RESPONSE']) {
      expect(await withDemo(status)).toMatchObject({ quotationNumber: 'QUO-0001' });
    }
    expect(mockPrisma.student.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ include: expect.objectContaining({ demos: expect.objectContaining({ where: { status: 'COMPLETED' } }) }) }),
    );
    for (const status of ['PAID', 'LOST', 'NOT_INTERESTED', 'JUNK']) {
      await expect(withDemo(status)).rejects.toThrow(/Complete a demo/);
    }
  });

  describe('registration fee of a second child (owner decision 2026-12-23)', () => {
    const noFee = { studentId: 's1', removeFee: true, feeRemovedReason: ' Brother of Jane ' };

    it('the Sales Head can leave it out, with a reason, when a brother or sister is enrolled', async () => {
      setupMockStudent('ENROLLED');
      mockPrisma.enrollmentHandover.findMany.mockResolvedValue([{ studentId: 'other' }]);
      expect(await service.previewQuotation({ studentId: 's1' }, testUser('u1'))).toMatchObject({ registrationFee: 100, canRemoveFee: true });
      const result: any = await service.generateQuotation(noFee, testUser('u1'));
      expect(result).toMatchObject({ registrationFee: 0, totalAmountDue: 500, feeRemovedReason: 'Brother of Jane' });
      await expect(service.generateQuotation({ ...noFee, feeRemovedReason: ' ' }, testUser('u1'))).rejects.toThrow(/Say why/);
    });

    it('also when both children are quoted together', async () => {
      setupMockStudent('NEGOTIATION');
      mockPrisma.quotation.count.mockResolvedValue(1);
      expect((await service.generateQuotation(noFee, testUser('u1')) as any).registrationFee).toBe(0);
    });

    it('is always charged for an only child, and a counsellor cannot remove it', async () => {
      setupMockStudent('ENROLLED');
      await expect(service.generateQuotation(noFee, testUser('u1'))).rejects.toThrow(/Only the Sales Head/);
      mockPrisma.enrollmentHandover.findMany.mockResolvedValue([{ studentId: 'other' }]);
      mockAuthzService.hasPermissions.mockImplementation((_id: string, codes: string[]) => Promise.resolve(!codes.includes('lead.reassign')));
      await expect(service.generateQuotation(noFee, testUser('u1'))).rejects.toThrow(/Only the Sales Head/);
      expect(await service.previewQuotation({ studentId: 's1' }, testUser('u1'))).toMatchObject({ registrationFee: 100, canRemoveFee: false });
    });
  });

  describe('per-subject offers', () => {
    it('applies an offer to the chosen subject only', async () => {
      setupMockStudent('NEGOTIATION', { requirements: [
        { subjectId: 'subj1', curriculumId: 'c1', gradeId: 'grade1', monthlyHours: 10, subject: { name: 'Math' }, curriculum: { name: 'CBSE' }, grade: { name: 'Grade 5', sortOrder: 6 } },
        { subjectId: 'subj2', curriculumId: 'c1', gradeId: 'grade1', monthlyHours: 5, subject: { name: 'Science' }, curriculum: { name: 'CBSE' }, grade: { name: 'Grade 5', sortOrder: 6 } },
      ] });
      const result: any = await service.generateQuotation(
        { studentId: 's1', offerDuration: 'EVERY_MONTH' as const, offerReason: 'Two children', subjectHours: [{ subjectId: 'subj1', monthlyHours: 10, offerHourlyRate: 40 }, { subjectId: 'subj2', monthlyHours: 5 }] },
        testUser('u1'),
      );
      // Normal: 10*50 + 5*50 = 750. Offer: 10*40 + 5*50 = 650.
      expect(Number(result.normalMonthlyTotal)).toBe(750);
      expect(Number(result.offerMonthlyTotal)).toBe(650);
      expect(Number(result.savingAmount)).toBe(100);
      expect(result.offerHourlyRate ?? null).toBeNull();
      const math = result.lineItems.find((l: any) => l.subjectId === 'subj1');
      const science = result.lineItems.find((l: any) => l.subjectId === 'subj2');
      expect(Number(math.appliedOfferHourlyRate)).toBe(40);
      expect(science.appliedOfferHourlyRate).toBeNull();
    });

    it('refuses a subject offer above the subject normal rate', async () => {
      setupMockStudent('NEGOTIATION');
      await expect(
        service.generateQuotation({ studentId: 's1', subjectHours: [{ subjectId: 'subj1', monthlyHours: 10, offerHourlyRate: 55 }] }, testUser('u1')),
      ).rejects.toThrow(BadRequestException);
    });

    it('lets an all-subjects offer win over subject offers', async () => {
      setupMockStudent('NEGOTIATION', { requirements: [
        { subjectId: 'subj1', curriculumId: 'c1', gradeId: 'grade1', monthlyHours: 10, subject: { name: 'Math' }, curriculum: { name: 'CBSE' }, grade: { name: 'Grade 5', sortOrder: 6 } },
        { subjectId: 'subj2', curriculumId: 'c1', gradeId: 'grade1', monthlyHours: 5, subject: { name: 'Science' }, curriculum: { name: 'CBSE' }, grade: { name: 'Grade 5', sortOrder: 6 } },
      ] });
      const result: any = await service.generateQuotation(
        { studentId: 's1', offerDuration: 'EVERY_MONTH' as const, offerReason: 'Two children', offerHourlyRate: 45, subjectHours: [{ subjectId: 'subj1', monthlyHours: 10, offerHourlyRate: 40 }, { subjectId: 'subj2', monthlyHours: 5 }] },
        testUser('u1'),
      );
      expect(Number(result.offerMonthlyTotal)).toBe(15 * 45);
      expect(result.lineItems.every((l: any) => Number(l.appliedOfferHourlyRate) === 45)).toBe(true);
    });
  });

  it('TEST 9: should reject when user does not own Lead and has no bypass', async () => {
    setupMockStudent('DEMO_COMPLETED');
    mockAuthzService.hasPermissions.mockResolvedValue(false);
    await expect(service.generateQuotation({ studentId: 's1' }, testUser('u2'))).rejects.toThrow(ForbiddenException);
  });

  it('CEO/Sales Head with lead.read-all can view quotations for another counsellor student', async () => {
    setupMockStudent('DEMO_COMPLETED');
    mockPrisma.quotation.findMany.mockResolvedValue([]);
    mockAuthzService.hasPermissions.mockResolvedValue(true);
    await expect(service.getQuotationsByStudent('s1', testUser('sales-head'))).resolves.toEqual([]);
    expect(mockAuthzService.hasPermissions).toHaveBeenCalledWith('sales-head', ['lead.read-all']);
  });

  it('Sales Counsellor cannot view quotations for another counsellor student', async () => {
    setupMockStudent('DEMO_COMPLETED');
    mockAuthzService.hasPermissions.mockResolvedValue(false);
    await expect(service.getQuotationsByStudent('s1', testUser('u2'))).rejects.toThrow(
      /You do not have permission to view quotations for this student/,
    );
  });

  it('Sales Counsellor can view quotations for an owned student', async () => {
    setupMockStudent('DEMO_COMPLETED');
    mockPrisma.quotation.findMany.mockResolvedValue([{ id: 'q1' }]);
    mockAuthzService.hasPermissions.mockResolvedValue(false);
    await expect(service.getQuotationsByStudent('s1', testUser('u1'))).resolves.toEqual([{ id: 'q1' }]);
  });

  it('should snapshot parent name and phone from Lead firstName/lastName/primaryPhone', async () => {
    setupMockStudent('DEMO_COMPLETED', {
      firstName: 'Aisha',
      lastName: 'Khan',
      primaryPhone: '971501112233',
    });
    const result: any = await service.generateQuotation({ studentId: 's1' }, testUser('u1'));
    expect(result.parentName).toBe('Aisha Khan');
    expect(result.parentPhone).toBe('971501112233');
    expect(result.parentEmail).toBeNull();
  });

  it('should use Requirement curriculum/grade for the header, not Student-level fields', async () => {
    setupMockStudent('DEMO_COMPLETED');
    const result: any = await service.generateQuotation({ studentId: 's1' }, testUser('u1'));
    expect(result.curriculumName).toBe('CBSE');
    expect(result.gradeName).toBe('Grade 5');
  });

  it('should reject mixed Curriculum + Grade combinations on preview and generate', async () => {
    setupMockStudent('DEMO_COMPLETED', {
      requirements: [
        {
          subjectId: 'subj1',
          curriculumId: 'c1',
          gradeId: 'g1',
          monthlyHours: 10,
          subject: { name: 'Math' },
          curriculum: { name: 'CBSE' },
          grade: { name: 'Grade 5', sortOrder: 5 },
        },
        {
          subjectId: 'subj2',
          curriculumId: 'c2',
          gradeId: 'g2',
          monthlyHours: 8,
          subject: { name: 'English' },
          curriculum: { name: 'IGCSE' },
          grade: { name: 'Grade 6', sortOrder: 6 },
        },
      ],
    });

    await expect(service.previewQuotation({ studentId: 's1' }, testUser('u1'))).rejects.toThrow(
      /same curriculum and grade/,
    );
    await expect(service.generateQuotation({ studentId: 's1' }, testUser('u1'))).rejects.toThrow(
      /same curriculum and grade/,
    );
  });

  it('should fail closed when FinanceSetting is missing', async () => {
    setupMockStudent('DEMO_COMPLETED');
    mockPrisma.financeSetting.findUnique.mockResolvedValue(null);
    await expect(service.generateQuotation({ studentId: 's1' }, testUser('u1'))).rejects.toThrow(BadRequestException);
  });

  it('should fail closed when quotation account details are missing', async () => {
    setupMockStudent('DEMO_COMPLETED');
    mockPrisma.financeSetting.findUnique.mockResolvedValue({
      code: 'DEFAULT',
      registrationFee: 100,
      currency: 'AED',
      accountHolderName: null,
      bankName: 'Test Bank',
      accountNumber: '123',
      iban: 'AE00',
    });
    await expect(service.generateQuotation({ studentId: 's1' }, testUser('u1'))).rejects.toThrow(
      /account details are not complete/,
    );
  });

  it('an INR quotation uses the INR price list, registration fee and bank account', async () => {
    setupMockStudent('DEMO_COMPLETED');
    mockPrisma.financeSetting.findUnique.mockImplementation(async ({ where }: any) =>
      where.code === 'INR' ? { code: 'INR', registrationFee: 2000, currency: 'INR', accountHolderName: 'India', bankName: 'HDFC', accountNumber: '99', iban: 'HDFC0001234' } : null,
    );
    mockPricingService.resolveHourlyRate.mockResolvedValue({ rate: 250, source: 'SLAB' });
    const result: any = await service.generateQuotation({ studentId: 's1', currency: 'INR' }, testUser('u1'));
    expect(mockPricingService.resolveHourlyRate).toHaveBeenCalledWith('c1', 6, 'subj1', expect.anything(), mockPrisma, 'INR');
    expect(result).toMatchObject({ currency: 'INR', registrationFee: 2000, bankName: 'HDFC', iban: 'HDFC0001234' });
    expect(result.totalAmountDue).toBe(result.normalMonthlyTotal + 2000);
  });

  it('says what is missing when INR is not set up, and never falls back to AED', async () => {
    setupMockStudent('DEMO_COMPLETED');
    mockPrisma.financeSetting.findUnique.mockImplementation(async ({ where }: any) => (where.code === 'DEFAULT' ? { code: 'DEFAULT', registrationFee: 100, currency: 'AED' } : null));
    await expect(service.previewQuotation({ studentId: 's1', currency: 'INR' }, testUser('u1'))).rejects.toThrow(/INR quotations are not set up yet/);
  });

  it('should snapshot account details onto the generated quotation', async () => {
    setupMockStudent('DEMO_COMPLETED');
    const result: any = await service.generateQuotation({ studentId: 's1' }, testUser('u1'));
    expect(result.accountHolderName).toBe('Test Holder');
    expect(result.bankName).toBe('Test Bank');
    expect(result.accountNumber).toBe('123456');
    expect(result.iban).toBe('AE000000000000000000001');
  });

  it('prices Economics at the requirement grade using the general slab', async () => {
    setupMockStudent('DEMO_COMPLETED', {
      requirements: [
        {
          subjectId: 'economics',
          curriculumId: 'cbse',
          gradeId: 'grade-5',
          monthlyHours: 15,
          subject: { name: 'Economics' },
          curriculum: { name: 'CBSE' },
          grade: { name: 'Grade 5', sortOrder: 6 },
        },
      ],
    });
    mockPricingService.resolveHourlyRate.mockResolvedValue({ rate: 11, source: 'SLAB' });

    const preview: any = await service.previewQuotation({ studentId: 's1' }, testUser('u1'));

    expect(mockPricingService.resolveHourlyRate).toHaveBeenCalledWith('cbse', 6, 'economics', expect.anything(), mockPrisma, 'AED');
    expect(preview.lineItems[0].originalHourlyRate).toBe(11);
    expect(preview.lineItems[0].normalMonthlyAmount).toBe(165);
    expect(preview.lineItems[0].pricingSource).toBe('SLAB');
    expect(preview.curriculumName).toBe('CBSE');
    expect(preview.gradeName).toBe('Grade 5');
  });

  it('uses an exceptional subject rate returned for the requirement subject', async () => {
    setupMockStudent('DEMO_COMPLETED', {
      requirements: [
        {
          subjectId: 'economics',
          curriculumId: 'cbse',
          gradeId: 'grade-5',
          monthlyHours: 15,
          subject: { name: 'Economics' },
          curriculum: { name: 'CBSE' },
          grade: { name: 'Grade 5', sortOrder: 6 },
        },
      ],
    });
    mockPricingService.resolveHourlyRate.mockResolvedValue({ rate: 14, source: 'EXCEPTIONAL_SUBJECT' });

    const preview: any = await service.previewQuotation({ studentId: 's1' }, testUser('u1'));

    expect(preview.lineItems[0].originalHourlyRate).toBe(14);
    expect(preview.lineItems[0].normalMonthlyAmount).toBe(210);
    expect(preview.lineItems[0].pricingSource).toBe('EXCEPTIONAL_SUBJECT');
  });

  it('should resolve pricing through the transaction client', async () => {
    setupMockStudent('DEMO_COMPLETED');
    await service.generateQuotation({ studentId: 's1', offerHourlyRate: 40, offerDuration: 'EVERY_MONTH' as const, offerReason: 'Two children' }, testUser('u1'));
    expect(mockPricingService.resolveHourlyRate).toHaveBeenCalledWith('c1', 6, 'subj1', expect.anything(), mockPrisma, 'AED');
  });

  it('should apply offer totals from the shared calculation engine', async () => {
    setupMockStudent('DEMO_COMPLETED');
    const result: any = await service.generateQuotation({ studentId: 's1', offerHourlyRate: 40, offerDuration: 'EVERY_MONTH' as const, offerReason: 'Two children' }, testUser('u1'));

    expect(result.normalMonthlyTotal).toBe(500);
    expect(result.offerMonthlyTotal).toBe(400);
    expect(result.savingAmount).toBe(100);
    expect(result.totalAmountDue).toBe(500);
  });

  it('should reject if offer rate is > normal rate', async () => {
    setupMockStudent('DEMO_COMPLETED');
    await expect(service.generateQuotation({ studentId: 's1', offerHourlyRate: 60 }, testUser('u1'))).rejects.toThrow(
      BadRequestException,
    );
  });

  it('preview and generate must use the same totals', async () => {
    setupMockStudent('DEMO_COMPLETED');
    const preview: any = await service.previewQuotation({ studentId: 's1', offerHourlyRate: 40, offerDuration: 'EVERY_MONTH' as const, offerReason: 'Two children' }, testUser('u1'));
    const generated: any = await service.generateQuotation({ studentId: 's1', offerHourlyRate: 40, offerDuration: 'EVERY_MONTH' as const, offerReason: 'Two children' }, testUser('u1'));
    expect(preview.normalMonthlyTotal).toBe(generated.normalMonthlyTotal);
    expect(preview.offerMonthlyTotal).toBe(generated.offerMonthlyTotal);
    expect(preview.totalAmountDue).toBe(generated.totalAmountDue);
    expect(preview.parentName).toBe(generated.parentName);
    expect(preview.curriculumName).toBe(generated.curriculumName);
  });

  it('should reject when requirement has no monthlyHours and no subjectHours override is provided', async () => {
    setupMockStudent('DEMO_COMPLETED', {
      requirements: [
        {
          subjectId: 'subj-no-hours',
          curriculumId: 'c1',
          gradeId: 'grade1',
          monthlyHours: null,
          subject: { name: 'Physics' },
          curriculum: { name: 'CBSE' },
          grade: { name: 'Grade 5', sortOrder: 6 },
        },
      ],
    });

    await expect(
      service.previewQuotation({ studentId: 's1' }, testUser('u1')),
    ).rejects.toThrow('Enter the agreed hours for Physics.');
  });

  it('should preview and generate successfully when dto.subjectHours provides hours for a requirement without hours', async () => {
    setupMockStudent('DEMO_COMPLETED', {
      requirements: [
        {
          subjectId: 'subj-override',
          curriculumId: 'c1',
          gradeId: 'grade1',
          monthlyHours: null,
          subject: { name: 'Chemistry' },
          curriculum: { name: 'CBSE' },
          grade: { name: 'Grade 5', sortOrder: 6 },
        },
      ],
    });
    mockPricingService.resolveHourlyRate.mockResolvedValue({ rate: 20, source: 'SLAB' });

    const preview: any = await service.previewQuotation(
      {
        studentId: 's1',
        subjectHours: [{ subjectId: 'subj-override', monthlyHours: 15 }],
      },
      testUser('u1'),
    );

    expect(preview.lineItems[0].monthlyHours).toBe(15);
    expect(preview.normalMonthlyTotal).toBe(300);

    const generated: any = await service.generateQuotation(
      {
        studentId: 's1',
        subjectHours: [{ subjectId: 'subj-override', monthlyHours: 15 }],
      },
      testUser('u1'),
    );

    expect(generated.lineItems[0].monthlyHours).toBe(15);
    expect(mockPrisma.requirement.updateMany).toHaveBeenCalledWith({
      where: { studentId: 's1', subjectId: 'subj-override' },
      data: { monthlyHours: 15 },
    });
  });

  describe('Mentoring handover: Sales cannot change monthly hours through a quotation', () => {
    const storedRequirement = (monthlyHours: unknown) => ({
      subjectId: 'subj1',
      curriculumId: 'c1',
      gradeId: 'grade1',
      monthlyHours,
      subject: { name: 'Math' },
      curriculum: { name: 'CBSE' },
      grade: { name: 'Grade 5', sortOrder: 6 },
    });
    const MENTORING_HEAD = ['mentoring.student.read-all', 'mentoring.allocation.manage'];
    const handedOver = (hours: unknown = 10) => {
      // Someone from Sales: may quote, but does not manage the student in Mentoring.
      mockAuthzService.hasPermissions.mockImplementation(async (_id: string, codes: string[]) => !codes.some((c) => MENTORING_HEAD.includes(c)));
      mockHandover.isPastFirstSale.mockResolvedValue(true);
      setupMockStudent('DEMO_COMPLETED', { requirements: [storedRequirement(hours)] });
      mockPrisma.requirement.findMany.mockResolvedValue([{ subjectId: 'subj1', monthlyHours: hours, hoursPeriod: 'MONTHLY', subject: { name: 'Math' } }]);
    };
    const LOCK_MESSAGE = /handed over to Mentoring.*Request the correction through Mentoring/s;

    it('BEFORE handover: hours supplied in the quotation are still saved exactly as before', async () => {
      setupMockStudent('DEMO_COMPLETED');

      const generated: any = await service.generateQuotation(
        { studentId: 's1', subjectHours: [{ subjectId: 'subj1', monthlyHours: 12 }] },
        testUser('u1'),
      );

      expect(generated.lineItems[0].monthlyHours).toBe(12);
      expect(mockPrisma.requirement.updateMany).toHaveBeenCalledWith({
        where: { studentId: 's1', subjectId: 'subj1' },
        data: { monthlyHours: 12 },
      });
      expect(mockPrisma.requirement.findMany).not.toHaveBeenCalled();
    });

    it('AFTER handover: changing the hours is rejected with an actionable message, nothing is written', async () => {
      handedOver(10);

      const attempt = service.generateQuotation(
        { studentId: 's1', subjectHours: [{ subjectId: 'subj1', monthlyHours: 20 }] },
        testUser('u1'),
      );

      await expect(attempt).rejects.toBeInstanceOf(ForbiddenException);
      await expect(attempt).rejects.toThrow(LOCK_MESSAGE);
      expect(mockPrisma.requirement.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.quotation.create).not.toHaveBeenCalled();
    });

    it('AFTER handover: preview cannot be used to price different hours either', async () => {
      handedOver(10);

      await expect(
        service.previewQuotation({ studentId: 's1', subjectHours: [{ subjectId: 'subj1', monthlyHours: 25 }] }, testUser('u1')),
      ).rejects.toThrow(LOCK_MESSAGE);
    });

    it('AFTER handover: setting hours on a requirement that has none is also a change and is rejected', async () => {
      handedOver(null);

      await expect(
        service.generateQuotation({ studentId: 's1', subjectHours: [{ subjectId: 'subj1', monthlyHours: 8 }] }, testUser('u1')),
      ).rejects.toThrow(LOCK_MESSAGE);
      expect(mockPrisma.requirement.updateMany).not.toHaveBeenCalled();
    });

    it('AFTER handover: a quotation can still be generated from the verified stored hours (no overrides)', async () => {
      handedOver(10);

      const result: any = await service.generateQuotation({ studentId: 's1' }, testUser('u1'));

      expect(result.lineItems[0].monthlyHours).toBe(10);
      expect(result.quotationNumber).toBe('QUO-0001');
      expect(mockPrisma.requirement.updateMany).not.toHaveBeenCalled();
    });

    it('AFTER handover: re-sending the same hours is not a change, so generation succeeds without any write', async () => {
      handedOver('10.00');

      const result: any = await service.generateQuotation(
        { studentId: 's1', subjectHours: [{ subjectId: 'subj1', monthlyHours: 10 }] },
        testUser('u1'),
      );

      expect(result.lineItems[0].monthlyHours).toBe(10);
      expect(mockPrisma.requirement.updateMany).not.toHaveBeenCalled();
    });

    it('AFTER handover: pricing, offer rate and notes keep working (only monthly hours are locked)', async () => {
      handedOver(10);
      mockPricingService.resolveHourlyRate.mockResolvedValue({ rate: 50, source: 'SLAB' });

      const result: any = await service.generateQuotation(
        { studentId: 's1', offerHourlyRate: 40, quotationNotes: 'Sibling discount', offerDuration: 'EVERY_MONTH' as const, offerReason: 'Two children' },
        testUser('u1'),
      );

      expect(result.offerHourlyRate).toBe(40);
      expect(result.offerMonthlyTotal).toBe(400);
      expect(result.normalMonthlyTotal).toBe(500);
      expect(result.quotationNotes).toBe('Sibling discount');
    });

    it('AFTER handover: an override for a subject that is not one of the student\'s requirements changes nothing and is allowed', async () => {
      handedOver(10);

      await expect(
        service.generateQuotation({ studentId: 's1', subjectHours: [{ subjectId: 'not-a-requirement', monthlyHours: 5 }] }, testUser('u1')),
      ).resolves.toBeDefined();
      expect(mockPrisma.requirement.updateMany).not.toHaveBeenCalled();
    });

    it('the rule is enforced in the service (every caller), after locking the lead and before any write', async () => {
      handedOver(10);

      await expect(
        service.generateQuotation({ studentId: 's1', subjectHours: [{ subjectId: 'subj1', monthlyHours: 11 }] }, testUser('u1')),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(1); // lead row locked so it cannot race a handover
      expect(mockHandover.isPastFirstSale).toHaveBeenCalledWith(mockPrisma, 's1');
      expect(mockPrisma.quotation.create).not.toHaveBeenCalled();
    });

    it('other rules are unchanged: an unauthorised user is still refused before the hours rule', async () => {
      handedOver(10);
      mockAuthzService.hasPermissions.mockResolvedValue(false);

      await expect(
        service.generateQuotation({ studentId: 's1', subjectHours: [{ subjectId: 'subj1', monthlyHours: 99 }] }, testUser('someone-else')),
      ).rejects.toThrow('You do not have permission to generate quotations for this student');
    });
  });

  describe('Mentoring handover: the Mentor changes the agreed hours through a quotation', () => {
    const schedule = (minutes: number) => ({ value: { version: 2, subjects: [{ subjectId: 'subj1', subjectName: 'Math', gradeId: 'grade1', gradeName: 'Grade 5', frequency: 'WEEKLY', totalMinutes: minutes, sessions: [{ day: 'Monday', durationMinutes: minutes }] }] } });
    const mentorOf = (hours: unknown, o: { limit?: number; minutes?: number } = {}) => {
      mockHandover.isPastFirstSale.mockResolvedValue(true);
      mockAuthzService.hasPermissions.mockResolvedValue(false);
      const requirement = { subjectId: 'subj1', studentId: 's1', curriculumId: 'c1', gradeId: 'grade1', monthlyHours: hours, hoursPeriod: 'MONTHLY', subject: { name: 'Math' }, curriculum: { name: 'CBSE' }, grade: { name: 'Grade 5', sortOrder: 6 } };
      setupMockStudent('PAID', { requirements: [requirement] });
      mockPrisma.requirement.findMany.mockResolvedValue([requirement]);
      const activation = { id: 'act1', handoverId: 'h1', studentId: 's1', status: 'ACTIVE', currentMentorUserId: 'mentor-1' };
      mockPrisma.mentoringActivation = { findFirst: jest.fn().mockResolvedValue(activation), findMany: jest.fn().mockResolvedValue([activation]), findUnique: jest.fn().mockResolvedValue(activation) };
      mockPrisma.mentoringSetting = { findUnique: jest.fn().mockResolvedValue(null) };
      mockPrisma.mentoringStaffProfile = { findMany: jest.fn().mockResolvedValue([{ userId: 'mentor-1', monthlyHourLimit: o.limit ?? 100 }]) };
      mockPrisma.enrollmentHandoverField = { findUnique: jest.fn().mockResolvedValue(o.minutes ? schedule(o.minutes) : null) };
      mockPrisma.activationSectionVerification = { findMany: jest.fn().mockResolvedValue([]) };
      mockPrisma.mentoringEvent = { create: jest.fn() };
    };
    const quote = (monthlyHours: number, hoursPeriod?: 'WEEKLY') => ({ studentId: 's1', subjectHours: [{ subjectId: 'subj1', monthlyHours, hoursPeriod }] });

    it('prices the new hours in the preview without saving anything', async () => {
      mentorOf(10);
      const preview: any = await service.previewQuotation(quote(16), testUser('mentor-1'));
      expect(preview.lineItems[0].monthlyHours).toBe(16);
      expect(mockPrisma.requirement.updateMany).not.toHaveBeenCalled();
    });

    it('saves them as the agreed hours when the quotation is generated, with a history entry', async () => {
      mentorOf(10);
      const q: any = await service.generateQuotation(quote(16, 'WEEKLY'), testUser('mentor-1'));
      expect(q.lineItems[0].monthlyHours).toBe(16);
      expect(mockPrisma.requirement.updateMany).toHaveBeenCalledWith({ where: { studentId: 's1', subjectId: 'subj1', removedAt: null }, data: { monthlyHours: 16, hoursPeriod: 'WEEKLY' } });
      expect(mockPrisma.mentoringEvent.create.mock.calls[0][0].data).toMatchObject({ type: 'MENTORING_SUBJECT_HOURS_CHANGED', payload: { from: 10, to: 16 } });
    });

    it('can set hours for a subject that has none yet', async () => {
      mentorOf(null);
      await service.generateQuotation(quote(5), testUser('mentor-1'));
      expect(mockPrisma.requirement.updateMany).toHaveBeenCalledTimes(1);
    });

    it('refuses hours over the Mentor\'s monthly limit, already in the preview', async () => {
      mentorOf(10, { limit: 12 });
      await expect(service.previewQuotation(quote(16), testUser('mentor-1'))).rejects.toThrow(/over their monthly limit/);
      await expect(service.generateQuotation(quote(16), testUser('mentor-1'))).rejects.toThrow(/over their monthly limit/);
      expect(mockPrisma.quotation.create).not.toHaveBeenCalled();
    });

    it('warns below the classes in the timetable, but still makes the quotation (owner decision 2027-01-01)', async () => {
      mentorOf(16, { minutes: 240 });
      await expect(service.previewQuotation(quote(8), testUser('mentor-1'))).resolves.toMatchObject({ overTimetable: ['Math'] });
      await expect(service.generateQuotation(quote(8), testUser('mentor-1'))).resolves.toBeDefined();
      mentorOf(16, { minutes: 120 });
      await expect(service.previewQuotation(quote(8), testUser('mentor-1'))).resolves.toMatchObject({ overTimetable: [] });
    });
  });

  describe('the rate agreed with the family (owner decision 2027-01-01)', () => {
    const past = (over: Record<string, unknown> = {}, line: Record<string, unknown> = {}) => ({
      studentId: 's1', studentName: 'Jane Doe', quotationNumber: 'QUO-9', quotationDate: new Date('2026-12-01'), sentToFinanceAt: new Date('2026-12-02'), headCheck: 'APPROVED', rateChanged: false, offerReason: 'Three children',
      lineItems: [{ subjectId: 'subj1', subjectName: 'Math', gradeName: 'Grade 5', originalHourlyRate: 50, appliedOfferHourlyRate: 40, offerDuration: 'EVERY_MONTH', ...line }], ...over,
    });
    const asMentor = () => {
      setupMockStudent('ENROLLED');
      mockHandover.isPastFirstSale.mockResolvedValue(true);
      mockAuthzService.hasPermissions.mockImplementation((_id: string, codes: string[]) => Promise.resolve(!codes.includes('lead.reassign')));
      mockPrisma.quotation.findMany.mockResolvedValue([past()]);
    };
    const data = () => mockPrisma.quotation.create.mock.calls[0][0].data;

    it('goes on without a question, keeps its reason and needs no check', async () => {
      asMentor();
      await service.generateQuotation({ studentId: 's1', offerHourlyRate: 40 }, testUser('mentor'));
      expect(data()).toMatchObject({ rateChanged: false, offerReason: 'Three children' });
      expect(data().headCheck).toBeUndefined();
      expect(data().lineItems.create[0].offerDuration).toBe('EVERY_MONTH');
    });

    it('going back to the normal rate needs a reason and the Sales Head, for a Mentor too', async () => {
      asMentor();
      await expect(service.generateQuotation({ studentId: 's1' }, testUser('mentor'))).rejects.toThrow('Say why the rate changes (Math, agreed at AED 40).');
      expect(mockPrisma.quotation.create).not.toHaveBeenCalled();
      await service.generateQuotation({ studentId: 's1', offerReason: 'Only one child now' }, testUser('mentor'));
      expect(data()).toMatchObject({ headCheck: 'PENDING', rateChanged: true, offerReason: 'Only one child now' });
      expect(mockAlerts.deliver).toHaveBeenCalledWith(expect.objectContaining({ type: 'QUOTATION_TO_VERIFY', message: expect.stringContaining('Only one child now') }));
    });

    it('a new offer asks how long it lasts and why', async () => {
      setupMockStudent('DEMO_COMPLETED');
      await expect(service.generateQuotation({ studentId: 's1', offerHourlyRate: 40 }, testUser('u1'))).rejects.toThrow('Choose how long the offer lasts');
      await expect(service.generateQuotation({ studentId: 's1', offerHourlyRate: 40, offerDuration: 'ONCE', offerReason: ' ' }, testUser('u1'))).rejects.toThrow('Say why this offer is given.');
      await service.generateQuotation({ studentId: 's1', offerHourlyRate: 40, offerDuration: 'ONCE', offerReason: 'More than 40 classes' }, testUser('u1'));
      expect(data()).toMatchObject({ offerReason: 'More than 40 classes', rateChanged: false });
      expect(data().lineItems.create[0].offerDuration).toBe('ONCE');
    });

    it('a Mentor offer the family never had goes to the Sales Head; an older offer may be used again', async () => {
      asMentor();
      mockPrisma.quotation.findMany.mockResolvedValue([past({}, { offerDuration: null })]);
      const dto = { studentId: 's1', offerDuration: 'EVERY_MONTH' as const, offerReason: 'As before' };
      await service.generateQuotation({ ...dto, offerHourlyRate: 40 }, testUser('mentor'));
      expect(data().headCheck).toBeUndefined();
      mockPrisma.quotation.create.mockClear();
      await service.generateQuotation({ ...dto, offerHourlyRate: 35 }, testUser('mentor'));
      expect(data().headCheck).toBe('PENDING');
    });

    it('the answer opens the Payment tab for a Mentor', async () => {
      const at = new Date();
      const q = { id: 'q1', studentId: 's1', leadId: 'lead-1', quotationNumber: 'QUO-1', studentName: 'Jane', createdBy: 'mentor', updatedAt: at, sentToFinanceAt: null, headCheck: 'PENDING', lead: { assignedToUserId: 'u1' } };
      mockPrisma.quotation.findUnique = jest.fn().mockResolvedValue(q);
      mockPrisma.quotation.findUniqueOrThrow = jest.fn().mockResolvedValue(q);
      mockPrisma.quotation.update = jest.fn();
      mockPrisma.$queryRaw = jest.fn().mockResolvedValue([]);
      mockPrisma.mentoringActivation.findFirst.mockResolvedValue({ id: 'act1' });
      await service.verify('q1', at.toISOString(), testUser('head'));
      expect(mockAlerts.deliver).toHaveBeenCalledWith(expect.objectContaining({ action: '/mentoring/students/act1?tab=payment', to: ['mentor'] }));
    });
  });

  describe('Sales Head check (owner decision 2026-12-29)', () => {
    const at = new Date('2026-12-29T08:00:00.000Z');
    const version = at.toISOString();
    const asCounsellor = () => mockAuthzService.hasPermissions.mockImplementation((_id: string, codes: string[]) => Promise.resolve(!codes.includes('lead.reassign')));
    const stored = (over: Record<string, unknown> = {}) => {
      const q = { id: 'q1', studentId: 's1', leadId: 'lead-1', quotationNumber: 'QUO-1', studentName: 'Jane Doe', createdBy: 'u1', updatedAt: at, sentToFinanceAt: null, headCheck: 'PENDING', lineItems: [], lead: { id: 'lead-1', assignedToUserId: 'u1' }, ...over };
      mockPrisma.quotation.findUnique = jest.fn().mockResolvedValue(q);
      mockPrisma.quotation.findUniqueOrThrow = jest.fn().mockResolvedValue(q);
      mockPrisma.quotation.update = jest.fn(({ data }: any) => Promise.resolve({ ...q, ...data }));
      mockPrisma.quotationLineItem = { deleteMany: jest.fn() };
      mockPrisma.$queryRaw = jest.fn().mockResolvedValue([]);
      return q;
    };
    const written = () => mockPrisma.quotation.update.mock.calls[0]?.[0].data;

    it('a counsellor quotation waits for the head, who is told', async () => {
      setupMockStudent('DEMO_COMPLETED');
      asCounsellor();
      mockPrisma.quotation.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'q1', ...data }));
      await service.generateQuotation({ studentId: 's1' }, testUser('u1'));
      expect(mockPrisma.quotation.create.mock.calls[0][0].data.headCheck).toBe('PENDING');
      expect(mockAlerts.deliver).toHaveBeenCalledWith(expect.objectContaining({ type: 'QUOTATION_TO_VERIFY', to: ['head'], entityId: 'q1' }));
    });

    it('the head and Mentoring need no check', async () => {
      setupMockStudent('DEMO_COMPLETED');
      mockPrisma.quotation.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'q1', ...data }));
      await service.generateQuotation({ studentId: 's1' }, testUser('head'));
      expect(mockPrisma.quotation.create.mock.calls[0][0].data).toMatchObject({ headCheck: 'APPROVED', headCheckById: 'head' });
      mockHandover.isPastFirstSale.mockResolvedValue(true);
      asCounsellor();
      await service.generateQuotation({ studentId: 's1' }, testUser('mentor'));
      expect(mockPrisma.quotation.create.mock.calls[1][0].data.headCheck).toBeUndefined();
      expect(mockAlerts.deliver).not.toHaveBeenCalled();
    });

    it('verifying and rejecting are saved and the counsellor is told', async () => {
      stored();
      await service.verify('q1', version, testUser('head'));
      expect(written()).toMatchObject({ headCheck: 'APPROVED', headCheckById: 'head' });
      expect(mockAlerts.deliver).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'QUOTATION_VERIFIED', to: ['u1', 'u1'], action: '/leads/lead-1?tab=finance' }));
      stored();
      await service.reject('q1', version, ' Offer too low ', testUser('head'));
      expect(written()).toMatchObject({ headCheck: 'REJECTED', headCheckReason: 'Offer too low' });
      expect(mockAlerts.deliver).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'QUOTATION_REJECTED' }));
      await expect(service.reject('q1', version, '  ', testUser('head'))).rejects.toThrow('Say what must change.');
    });

    it('refuses an answer about an older version, or once it is with Finance', async () => {
      stored();
      await expect(service.verify('q1', '2026-12-29T07:00:00.000Z', testUser('head'))).rejects.toThrow('changed while you had it open');
      stored({ sentToFinanceAt: at, headCheck: 'APPROVED' });
      await expect(service.reject('q1', version, 'no', testUser('head'))).rejects.toThrow('already with Finance');
      expect(mockPrisma.quotation.update).not.toHaveBeenCalled();
    });

    it('a change by the head is verified at once and clears an old offer', async () => {
      setupMockStudent('NEGOTIATION');
      stored({ headCheck: 'REJECTED', offerHourlyRate: 40, financeDecision: 'WITHDRAWN' });
      await service.edit('q1', { studentId: 's1', version }, testUser('head'));
      expect(written()).toMatchObject({ headCheck: 'APPROVED', offerHourlyRate: null, offerMonthlyTotal: null, financeDecision: null });
      expect(mockPrisma.quotationLineItem.deleteMany).toHaveBeenCalledWith({ where: { quotationId: 'q1' } });
      expect(mockAlerts.deliver).toHaveBeenCalledWith(expect.objectContaining({ type: 'QUOTATION_VERIFIED' }));
    });

    it('a counsellor corrects a rejected one, which waits again, but cannot change a verified one', async () => {
      setupMockStudent('NEGOTIATION');
      asCounsellor();
      stored({ headCheck: 'REJECTED', headCheckReason: 'Too low' });
      await service.edit('q1', { studentId: 's1', version }, testUser('u1'));
      expect(written()).toMatchObject({ headCheck: 'PENDING', headCheckReason: null });
      expect(mockAlerts.deliver).toHaveBeenCalledWith(expect.objectContaining({ type: 'QUOTATION_TO_VERIFY', message: expect.stringContaining('Corrected quotation') }));
      stored({ headCheck: 'APPROVED' });
      await expect(service.edit('q1', { studentId: 's1', version }, testUser('u1'))).rejects.toThrow('Only the Sales Head can change a verified quotation');
      expect(mockPrisma.quotation.update).not.toHaveBeenCalled();
    });
  });

  describe('Send to Finance', () => {
    const perms = (granted: string[]) =>
      mockAuthzService.hasPermissions.mockImplementation(async (_id: string, codes: string[]) => codes.every((c) => granted.includes(c)));

    beforeEach(() => {
      mockPrisma.quotation.findUnique = jest.fn();
      mockPrisma.quotation.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    });

    it('Sales sees every quotation of the student', async () => {
      setupMockStudent('NEGOTIATION');
      perms(['quotation.create']);
      mockPrisma.quotation.findMany.mockResolvedValue([]);
      await service.getQuotationsByStudent('s1', testUser('u1'));
      expect(mockPrisma.quotation.findMany.mock.calls[0][0].where).toEqual({ studentId: 's1' });
    });

    it('everyone else sees only quotations sent to Finance', async () => {
      setupMockStudent('NEGOTIATION');
      perms(['quotation.read', 'lead.read-all']);
      mockPrisma.quotation.findMany.mockResolvedValue([]);
      await service.getQuotationsByStudent('s1', testUser('finance-1'));
      expect(mockPrisma.quotation.findMany.mock.calls[0][0].where).toEqual({ studentId: 's1', sentToFinanceAt: { not: null } });
    });

    it('hands the payment to Finance for the counsellor who owns the lead', async () => {
      perms(['quotation.create']);
      mockPrisma.quotation.findUnique.mockResolvedValue({ id: 'q1', studentId: 's1', lead: { assignedToUserId: 'u1' } });
      await service.sendToFinance('q1', payment, testUser('u1'));
      expect(mockPayments.send).toHaveBeenCalledWith('q1', payment, 'u1');
    });

    it('another counsellor cannot send or withdraw it', async () => {
      perms(['quotation.create']);
      mockPrisma.quotation.findUnique.mockResolvedValue({ id: 'q1', studentId: 's1', lead: { assignedToUserId: 'u1' } });
      await expect(service.sendToFinance('q1', payment, testUser('u2'))).rejects.toThrow(ForbiddenException);
      await expect(service.withdraw('q1', 'Other subjects', testUser('u2'))).rejects.toThrow(ForbiddenException);
      expect(mockPayments.send).not.toHaveBeenCalled();
      expect(mockPayments.withdraw).not.toHaveBeenCalled();
    });
  });

  describe("Mentors quote their own students (owner decision 2026-12-15)", () => {
    const perms = (granted: string[]) =>
      mockAuthzService.hasPermissions.mockImplementation(async (_id: string, codes: string[]) => codes.every((c) => granted.includes(c)));

    it("the assigned Mentor may generate a quotation for the student", async () => {
      setupMockStudent("ENROLLED");
      perms(["quotation.create"]);
      mockHandover.isPastFirstSale.mockResolvedValue(true);
      mockPrisma.mentoringActivation.findFirst.mockResolvedValue({ id: "a1" });
      await expect(service.generateQuotation({ studentId: "s1" }, testUser("mentor-1"))).resolves.toBeDefined();
      expect(mockPrisma.mentoringActivation.findFirst.mock.calls[0][0].where).toEqual(
        expect.objectContaining({ studentId: "s1", currentMentorUserId: "mentor-1" }),
      );
    });

    it("a Mentor who is not assigned to the student is refused", async () => {
      setupMockStudent("ENROLLED");
      perms(["quotation.create"]);
      mockPrisma.mentoringActivation.findFirst.mockResolvedValue(null);
      await expect(service.generateQuotation({ studentId: "s1" }, testUser("mentor-2"))).rejects.toThrow(ForbiddenException);
    });

    it("after handover there is no registration fee and no lead stage gate", async () => {
      setupMockStudent("LOST");
      mockHandover.isPastFirstSale.mockResolvedValue(true);
      const preview: any = await service.previewQuotation({ studentId: "s1" }, testUser("u1"));
      expect(preview.registrationFee).toBe(0);
      expect(preview.totalAmountDue).toBe(preview.normalMonthlyTotal);
    });

    it("before handover the stage gate and registration fee stay", async () => {
      setupMockStudent("LOST");
      await expect(service.previewQuotation({ studentId: "s1" }, testUser("u1"))).rejects.toThrow(/Complete a demo/);
    });
  });

  describe("Finance's list of sent quotations", () => {
    it.each([
      [undefined, { sentToFinanceAt: { not: null }, financeAcceptedAt: null, financeDecision: null }],
      ["returned" as const, { sentToFinanceAt: { not: null }, financeAcceptedAt: null, financeDecision: "RETURNED" }],
      ["accepted" as const, { sentToFinanceAt: { not: null }, financeAcceptedAt: { not: null } }],
      ["all" as const, { sentToFinanceAt: { not: null } }],
    ])("%s shows only quotations that were sent", async (state, where) => {
      mockPrisma.quotation.count = jest.fn().mockResolvedValue(0);
      mockPrisma.quotation.findMany.mockResolvedValue([]);
      await service.listForFinance(state);
      expect(mockPrisma.quotation.findMany.mock.calls[0][0].where).toEqual(where);
    });
  });
});
