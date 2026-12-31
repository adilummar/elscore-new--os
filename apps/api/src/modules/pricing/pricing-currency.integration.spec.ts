/**
 * Two price lists side by side, against a REAL PostgreSQL database.
 * Skipped unless FINANCE_IT_DATABASE_URL is set (see cash-bank.integration.spec.ts for how to run).
 */
import { PrismaService } from '../../common/prisma/prisma.service';

import { PricingService } from './pricing.service';

const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('AED and INR price lists (real database)', () => {
  let prisma: PrismaService;
  let pricing: PricingService;
  const code = `CUR${Date.now().toString(36)}`.toUpperCase();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    pricing = new PricingService(prisma, { recordInTx: jest.fn() } as never);
  });
  afterAll(() => prisma.$disconnect());

  it('keeps a slab and a subject rate per currency, and still refuses two in the same one', async () => {
    const curriculumId = (await prisma.curriculum.create({ data: { code, name: code } })).id;
    const subjectId = (await prisma.subject.create({ data: { code, name: code } })).id;
    const slab = { curriculumId, gradeFrom: 1, gradeTo: 5 };
    await pricing.createPricingSlab({ ...slab, hourlyRate: 11 }, 'u');
    await pricing.createPricingSlab({ ...slab, hourlyRate: 250, currency: 'INR' }, 'u');
    await expect(pricing.createPricingSlab({ ...slab, hourlyRate: 260, currency: 'INR' }, 'u')).rejects.toThrow(/already a price/);
    const rate = (currency?: 'INR') => pricing.resolveHourlyRate(curriculumId, 3, subjectId, null, undefined, currency);
    expect([(await rate()).rate, (await rate('INR')).rate]).toEqual([11, 250]);

    await pricing.createExceptionalRate({ subjectId, hourlyRate: 14 }, 'u');
    await pricing.createExceptionalRate({ subjectId, hourlyRate: 300, currency: 'INR' }, 'u');
    await expect(pricing.createExceptionalRate({ subjectId, hourlyRate: 310, currency: 'INR' }, 'u')).rejects.toThrow(/already a special rate/);
    expect([(await rate()).rate, (await rate('INR')).rate]).toEqual([14, 300]);
  });

  it('saves the INR fee and account without touching the AED ones', async () => {
    const aed = await pricing.getFinanceSetting();
    await pricing.upsertFinanceSetting({ registrationFee: 2000, accountHolderName: 'A', bankName: 'B', accountNumber: '1', iban: 'HDFC0001234', currency: 'INR' }, 'u');
    expect(await pricing.getFinanceSetting('INR')).toMatchObject({ code: 'INR', currency: 'INR', iban: 'HDFC0001234' });
    expect(await pricing.getFinanceSetting()).toEqual(aed);
  });
});
