import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PERMISSIONS_KEY } from '../../common/rbac/require-permissions.decorator';

import { DashboardService } from './dashboard.service';
import { WorkingHoursDto } from './dto/working-hours.dto';
import { WorkingHoursController } from './working-hours.controller';
import { STANDARD_HOURS, WorkingHoursService } from './working-hours.service';

const errors = (body: object) => validateSync(plainToInstance(WorkingHoursDto, body)).map((e) => e.property);

describe('working hours: what may be saved', () => {
  it('is for people who manage the working schedule: the CEO and the HR Manager', () => {
    expect(Reflect.getMetadata(PERMISSIONS_KEY, WorkingHoursController)).toEqual(['attendance.settings.manage']);
  });

  it('refuses a wrong time, no working day, a day twice and a day that does not exist', () => {
    expect(errors(STANDARD_HOURS)).toEqual([]);
    expect(errors({ ...STANDARD_HOURS, startTime: '9' })).toEqual(['startTime']);
    for (const workingDays of [[], [1, 1], [7]]) expect(errors({ ...STANDARD_HOURS, workingDays })).toEqual(['workingDays']);
  });
});

// Runs against a real Postgres when FINANCE_IT_DATABASE_URL is set.
const url = process.env.FINANCE_IT_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('working hours (real database)', () => {
  let prisma: PrismaService;
  let hours: WorkingHoursService;
  let userId: string;
  const run = `${Date.now().toString(36)}w`;
  const ist = (value: string) => new Date(`${value}:00+05:30`);

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    prisma = new PrismaService();
    await prisma.$connect();
    await prisma.contactWorkingHours.deleteMany();
    hours = new WorkingHoursService(prisma, new AuditService(prisma));
    userId = (await prisma.user.create({ data: { email: `hours-${run}@it.test`, passwordHash: 'x', status: 'ACTIVE' } })).id;
    await prisma.lead.create({
      data: { businessId: `LED-${run}`, firstName: 'Night', primaryPhone: `+971${Date.now()}`, source: 'GOOGLE', creationChannel: 'SALES_HEAD', createdByUserId: userId, assignedToUserId: userId, createdAt: ist('2026-12-30T22:00') },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('starts at the standard 9 to 5, and the list follows a change at once', async () => {
    const list = async (at: string) => (await new DashboardService(prisma, hours, {} as any).getDelayedLeads(userId, false, ist(at))).delayedLeads.map((l) => l.overdueMinutes);
    expect(await hours.get()).toEqual(STANDARD_HOURS);
    expect(await list('2026-12-31T09:14')).toEqual([]);
    expect(await list('2026-12-31T09:30')).toEqual([15]);
    expect(await list('2026-12-31T20:00')).toEqual([465]); // 8 working hours less 15 minutes

    await hours.save({ startTime: '10:00', endTime: '19:00', workingDays: [5, 4, 1, 2, 3] }, userId);
    expect(await hours.get()).toEqual({ startTime: '10:00', endTime: '19:00', workingDays: [1, 2, 3, 4, 5] });
    expect(await list('2026-12-31T09:30')).toEqual([]);
    expect(await list('2026-12-31T10:20')).toEqual([5]);

    const log = await prisma.auditEvent.findFirst({ where: { action: 'WORKING_HOURS_CHANGED', actorUserId: userId } });
    expect(log?.oldValue).toEqual(STANDARD_HOURS);
  });

  it('refuses an end before the start and keeps the saved hours', async () => {
    const before = await hours.get();
    await expect(hours.save({ startTime: '17:00', endTime: '09:00', workingDays: [1] }, userId)).rejects.toThrow('The end time must be after the start time.');
    expect(await hours.get()).toEqual(before);
  });
});
