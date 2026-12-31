import { BadRequestException, ConflictException, ValidationPipe } from '@nestjs/common';

import { ImportLeadsDto } from './dto/lead-bulk.dto';
import { LeadBulkService } from './lead-bulk.service';
import { LeadService } from './lead.service';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

function setup(o: { leads?: object[]; person?: object | null; turns?: (string | null)[]; duplicate?: string } = {}) {
  let n = 0;
  const prisma: any = {
    $transaction: jest.fn((cb) => cb(prisma)),
    $queryRaw: jest.fn((_t: unknown, phone: string) => Promise.resolve(phone === o.duplicate ? [{ id: 'old' }] : [])),
    user: { findFirst: jest.fn().mockResolvedValue(o.person === undefined ? { id: 'asha' } : o.person) },
    lead: {
      findMany: jest.fn().mockResolvedValue(o.leads ?? []),
      findFirst: jest.fn().mockResolvedValue({ businessId: 'LED-OLD', assignedToUserId: 'caro', assignedToUser: { email: 'c@x', employee: null } }),
      update: jest.fn(({ where, data }) => Promise.resolve({ id: where.id, ...data })),
      create: jest.fn(({ data }) => Promise.resolve({ id: `new-${++n}`, ...data })),
    },
    student: { create: jest.fn().mockResolvedValue({ id: 's' }) },
    leadStatusHistory: { create: jest.fn() },
    leadAssignmentHistory: { create: jest.fn() },
    salesNote: { create: jest.fn() },
  };
  const audit = { recordInTx: jest.fn() } as any;
  const turns = [...(o.turns ?? [])];
  const roundRobin = { getNextAssignee: jest.fn(() => Promise.resolve({ userId: turns.shift() ?? null })) } as any;
  const leads = new LeadService(prisma, audit, { nextIdInTx: jest.fn().mockResolvedValue('LED-1') } as any, roundRobin, {} as any);
  const alerts = { leadsOwned: jest.fn() };
  return { prisma, audit, roundRobin, alerts, service: new LeadBulkService(prisma, audit, roundRobin, leads, alerts as any) };
}
const history = (p: any) => p.leadAssignmentHistory.create.mock.calls.map((c: any) => c[0].data);
const line = (primaryPhone: string, over: object = {}) => ({ firstName: 'Noor', primaryPhone, whatsappNumber: '', email: '', source: 'WEBSITE', studentName: '', note: '', ...over });

describe('bulk assign', () => {
  it('gives the leads to one person, with history, and leaves out what is already theirs or gone', async () => {
    const { prisma, service, audit, alerts } = setup({ leads: [{ id: A, assignedToUserId: 'binu' }, { id: B, assignedToUserId: 'asha' }] });
    await expect(service.assign({ leadIds: [A, B, C], assign: 'PERSON', assignedToUserId: 'asha', reason: ' On leave ' }, 'head'))
      .resolves.toEqual({ assigned: 1, unchanged: 1, notFound: 1 });
    expect(history(prisma)).toEqual([{ leadId: A, oldOwnerUserId: 'binu', newOwnerUserId: 'asha', reason: 'On leave', assignmentType: 'MANUAL_SALES_HEAD', assignedByUserId: 'head' }]);
    expect(audit.recordInTx).toHaveBeenCalledTimes(1);
    expect(alerts.leadsOwned).toHaveBeenCalledWith([{ leadId: A, userId: 'asha' }], 'head');
  });

  it('shares them by the round robin', async () => {
    const { prisma, service } = setup({ leads: [{ id: A, primaryPhone: '1', assignedToUserId: null }, { id: B, primaryPhone: '2', assignedToUserId: null }], turns: ['asha', 'binu'] });
    await service.assign({ leadIds: [A, B], assign: 'ROUND_ROBIN' }, 'head');
    expect(history(prisma).map((h: any) => [h.leadId, h.newOwnerUserId, h.assignmentType])).toEqual([[A, 'asha', 'AUTOMATIC_ROUND_ROBIN'], [B, 'binu', 'AUTOMATIC_ROUND_ROBIN']]);
  });

  it('gives a family that enquired before back to its counsellor, without using a turn', async () => {
    const { prisma, service, roundRobin } = setup({ duplicate: '971500000001', leads: [{ id: A, primaryPhone: '+971 50 000 0001', assignedToUserId: null }, { id: B, primaryPhone: '2', assignedToUserId: null }], turns: ['asha'] });
    await service.assign({ leadIds: [A, B], assign: 'ROUND_ROBIN' }, 'head');
    expect(history(prisma).map((h: any) => [h.leadId, h.newOwnerUserId, h.assignmentType])).toEqual([[A, 'caro', 'REASSIGNMENT'], [B, 'asha', 'AUTOMATIC_ROUND_ROBIN']]);
    expect(roundRobin.getNextAssignee).toHaveBeenCalledTimes(1);
  });

  it('refuses someone outside Sales, and a paused round robin', async () => {
    await expect(setup({ person: null }).service.assign({ leadIds: [A], assign: 'PERSON', assignedToUserId: 'tutor' }, 'head')).rejects.toBeInstanceOf(BadRequestException);
    await expect(setup({ leads: [{ id: A, primaryPhone: '1', assignedToUserId: null }] }).service.assign({ leadIds: [A], assign: 'ROUND_ROBIN' }, 'head')).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('lead import', () => {
  it('adds good lines, skips a known number, and reports a bad line without stopping', async () => {
    const { prisma, service, roundRobin } = setup({ duplicate: '971500000002', turns: ['asha', 'binu'] });
    const { results } = await service.import({
      assign: 'ROUND_ROBIN',
      rows: [line('+971500000001', { studentName: 'Zara', note: 'Maths' }), line('+971500000002'), line('+97150'), line('+971500000003', { source: 'TIKTOK' }), line('+971500000004', { source: 'REFERRAL' })],
    }, 'head');
    expect(results.map((r) => r.status)).toEqual(['ADDED', 'DUPLICATE', 'FAILED', 'FAILED', 'ADDED']);
    expect(results[3]).toEqual({ status: 'FAILED', message: 'Unknown source' });
    expect(roundRobin.getNextAssignee).toHaveBeenCalledTimes(2); // none used by the skipped and bad lines
    expect(prisma.lead.create.mock.calls.map((c: any) => c[0].data.assignedToUserId)).toEqual(['asha', 'binu']);
    expect(prisma.lead.create.mock.calls[0][0].data).not.toHaveProperty('note');
    expect(prisma.student.create.mock.calls[0][0].data).toMatchObject({ firstName: 'Zara' });
    expect(prisma.salesNote.create).toHaveBeenCalledTimes(1);
    expect(history(prisma)[0]).toMatchObject({ reason: 'Imported from a file', assignmentType: 'AUTOMATIC_ROUND_ROBIN' });
  });

  it('can leave them with no owner', async () => {
    const { prisma, service } = setup();
    await service.import({ assign: 'NOBODY', rows: [line('+971500000001')] }, 'head');
    expect(prisma.lead.create.mock.calls[0][0].data.assignedToUserId).toBeNull();
    expect(history(prisma)).toEqual([]);
  });

  it('refuses when the round robin has nobody', async () => {
    await expect(setup().service.import({ assign: 'ROUND_ROBIN', rows: [line('+971500000001')] }, 'head')).rejects.toBeInstanceOf(ConflictException);
  });

  it('keeps the lines as sent when they pass the same pipe as main.ts', async () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true } });
    const send = (rows: unknown) => pipe.transform({ assign: 'NOBODY', rows }, { type: 'body', metatype: ImportLeadsDto });
    const rows = [line('+971500000001')];
    expect((await send(rows)).rows).toEqual(rows);
    await expect(send(['x'])).rejects.toBeInstanceOf(BadRequestException);
    await expect(send(Array.from({ length: 51 }, () => rows[0]))).rejects.toBeInstanceOf(BadRequestException);
  });
});
