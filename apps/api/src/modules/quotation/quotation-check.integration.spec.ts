import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AlertsService } from '../notification/alerts.service';
import { PricingService } from '../pricing/pricing.service';
import { openTodoIds } from '../notification/todo';

import { QuotationService } from './quotation.service';

// Runs against a real Postgres when FINANCE_IT_DATABASE_URL is set.
const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('Sales Head check of a quotation (real database)', () => {
  let prisma: PrismaService;
  let service: QuotationService;
  let head: { id: string; email: string };
  let sales: { id: string; email: string };
  let studentId: string;
  let pricing: PricingService;
  let ref: { subjectId: string; curriculumId: string; gradeId: string };
  const run = `${Date.now().toString(36)}h`;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    const user = async (name: string, code: string) => {
      const role = await prisma.role.upsert({ where: { code }, update: {}, create: { code, name: code } });
      return prisma.user.create({ data: { email: `${name}-${run}@it.test`, passwordHash: 'x', status: 'ACTIVE', userRoles: { create: { roleId: role.id } } }, select: { id: true, email: true } });
    };
    head = await user('head', 'SALES_HEAD');
    sales = await user('sales', 'SALES_COUNSELLOR');
    const subject = await prisma.subject.create({ data: { name: `Maths ${run}`, code: `M${run}` } });
    const curriculum = await prisma.curriculum.create({ data: { name: `CBSE ${run}`, code: `C${run}` } });
    const grade = await prisma.grade.create({ data: { name: `8 ${run}`, code: `G${run}`, sortOrder: 9 } });
    await prisma.sequence.upsert({ where: { entityType: 'QUO' }, update: {}, create: { entityType: 'QUO', prefix: 'QUO' } });
    await prisma.financeSetting.upsert({
      where: { code: 'DEFAULT' }, update: {},
      create: { code: 'DEFAULT', registrationFee: 200, currency: 'AED', accountHolderName: 'A', bankName: 'B', accountNumber: '1', iban: 'I' },
    });
    ref = { subjectId: subject.id, curriculumId: curriculum.id, gradeId: grade.id };
    pricing = new PricingService(prisma, { recordInTx: jest.fn() } as never);
    await pricing.createPricingSlab({ curriculumId: curriculum.id, gradeFrom: 9, gradeTo: 9, hourlyRate: 50, currency: 'AED' }, head.id);
    const lead = await prisma.lead.create({ data: { businessId: `LED-${run}`, firstName: 'Parent', primaryPhone: `+971${Date.now()}`, source: 'GOOGLE', creationChannel: 'SALES_HEAD', status: 'NEGOTIATION', createdByUserId: sales.id, assignedToUserId: sales.id } });
    const student = await prisma.student.create({ data: { businessId: `STU-${run}`, leadId: lead.id, firstName: 'Jini' } });
    studentId = student.id;
    await prisma.requirement.create({ data: { businessId: `REQ-${run}`, studentId, subjectId: subject.id, curriculumId: curriculum.id, gradeId: grade.id, monthlyHours: 8 } });

    const authz = { hasPermissions: (id: string, codes: string[]) => Promise.resolve(id === head.id || codes.every((c) => c === 'quotation.create')) };
    service = new QuotationService(
      prisma, { recordInTx: jest.fn() } as never, new IdGeneratorService(prisma),
      pricing,
      authz as never, { isPastFirstSale: () => Promise.resolve(false) } as never, {} as never, new AlertsService(prisma),
    );
  });

  afterAll(() => prisma?.$disconnect());

  const todo = async (userId: string) => {
    const rows = await prisma.notification.findMany({ where: { recipientUserId: userId }, orderBy: { createdAt: 'desc' } });
    const open = await openTodoIds(prisma, rows, userId);
    return rows.filter((r) => open.has(r.id)).map((r) => r.type);
  };
  const versionOf = (q: { updatedAt: Date } | null) => q!.updatedAt.toISOString();

  it('goes from the counsellor to the head and back, with the To do list following', async () => {
    const made = await service.generateQuotation({ studentId, offerHourlyRate: 40, offerDuration: 'EVERY_MONTH', offerReason: 'Two children' }, sales);
    expect(made).toMatchObject({ headCheck: 'PENDING' });
    expect((await service.listForHead('PENDING')).rows.map((r) => r.id)).toContain(made.id);
    expect(await todo(head.id)).toEqual(['QUOTATION_TO_VERIFY']);

    const rejected = await service.reject(made.id, versionOf(made), 'Offer is too low', head);
    expect(rejected).toMatchObject({ headCheck: 'REJECTED', headCheckReason: 'Offer is too low' });
    expect([await todo(head.id), await todo(sales.id)]).toEqual([[], ['QUOTATION_REJECTED']]);

    const corrected = await service.edit(made.id, { studentId, offerHourlyRate: 45, offerDuration: 'EVERY_MONTH', offerReason: 'Two children', version: versionOf(rejected) }, sales);
    expect(corrected).toMatchObject({ headCheck: 'PENDING', headCheckReason: null, quotationNumber: made.quotationNumber });
    expect(Number(corrected!.totalAmountDue)).toBe(8 * 45 + 200);
    expect(corrected!.lineItems).toHaveLength(1);
    expect([await todo(head.id), await todo(sales.id)]).toEqual([['QUOTATION_TO_VERIFY'], []]);

    // The head still has the old version on the screen.
    await expect(service.verify(made.id, versionOf(rejected), head)).rejects.toThrow('changed while you had it open');

    const changed = await service.edit(made.id, { studentId, version: versionOf(corrected) }, head);
    expect(changed).toMatchObject({ headCheck: 'APPROVED', headCheckById: head.id, offerHourlyRate: null, offerMonthlyTotal: null });
    expect(Number(changed!.totalAmountDue)).toBe(8 * 50 + 200);
    expect(await todo(head.id)).toEqual([]);
    await expect(service.edit(made.id, { studentId, version: versionOf(changed) }, sales)).rejects.toThrow('Only the Sales Head');
  });

  it('quotes in rupees from the INR prices once they are set, and stays in the billed currency', async () => {
    const slab = { curriculumId: ref.curriculumId, gradeFrom: 9, gradeTo: 9 };
    await pricing.createPricingSlab({ ...slab, hourlyRate: 900, currency: 'INR' }, head.id);
    await expect(pricing.createPricingSlab({ ...slab, hourlyRate: 950, currency: 'INR' }, head.id)).rejects.toThrow('There is already a price');
    // The same subject and grade can have one special rate in each currency.
    await pricing.createExceptionalRate({ subjectId: ref.subjectId, gradeId: ref.gradeId, hourlyRate: 60, currency: 'AED' }, head.id);
    await pricing.createExceptionalRate({ subjectId: ref.subjectId, gradeId: ref.gradeId, hourlyRate: 1000, currency: 'INR' }, head.id);
    await pricing.upsertFinanceSetting({ registrationFee: 2000, accountHolderName: 'A', bankName: 'HDFC', accountNumber: '1', iban: 'HDFC0001234', currency: 'INR' }, head.id);

    const made = await service.generateQuotation({ studentId, currency: 'INR' }, head);
    expect(made).toMatchObject({ currency: 'INR', bankName: 'HDFC', iban: 'HDFC0001234' });
    expect(Number(made.totalAmountDue)).toBe(8 * 1000 + 2000);
    const back = await service.edit(made.id, { studentId, currency: 'AED', version: versionOf(made) }, head);
    expect(back).toMatchObject({ currency: 'AED', bankName: 'B' });
    expect(Number(back!.totalAmountDue)).toBe(8 * 60 + 200);

    const bill = await prisma.invoice.create({ data: { businessId: `INV-${run}`, studentId, createdBy: head.id, currency: 'INR', status: 'ISSUED' } });
    await expect(service.previewQuotation({ studentId }, head)).rejects.toThrow('billed in INR');
    await prisma.invoice.update({ where: { id: bill.id }, data: { status: 'VOIDED' } });
    expect(await service.previewQuotation({ studentId }, head)).toMatchObject({ currency: 'AED' });
  });

  it('two answers at once: only one is saved', async () => {
    const made = await service.generateQuotation({ studentId }, sales);
    const results = await Promise.allSettled([service.verify(made.id, versionOf(made), head), service.reject(made.id, versionOf(made), 'No', head)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
});
