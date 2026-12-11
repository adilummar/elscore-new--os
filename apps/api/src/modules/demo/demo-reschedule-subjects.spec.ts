import { DemoStatus } from '@prisma/client';

import { DemoService } from './demo.service';

/**
 * Rescheduling and subjects. Since 2026-12-10 each subject is its own booking, so moving one never moves another. Older bookings can
 * hold several subjects back to back; moving one of those used to give every subject the same start and length, stacking them
 * (DMO-0017 and DMO-0005 on staging). They now move together, each keeping its own length and place.
 */
describe('DemoService.rescheduleDemo and the subjects of a booking', () => {
  const at = (hhmm: string, day = '2026-12-20') => new Date(`${day}T${hhmm}:00.000Z`);
  const session = (id: string, order: number, from: string, to: string, minutes: number) => ({
    id, sessionOrder: order, scheduledStart: at(from), scheduledEnd: at(to), durationMinutes: minutes, tutorAssignments: [],
  });

  const build = (sessions: ReturnType<typeof session>[]) => {
    const tx: any = {
      demo: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'demo-1', status: DemoStatus.SCHEDULED, tutorId: null, scheduledAt: sessions[0].scheduledStart, bookedByUserId: 'sales-1', studentId: 'student-1',
          student: { lead: { assignedToUserId: 'sales-1' } },
        }),
        update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'demo-1', ...data })),
      },
      demoBooking: { findFirst: jest.fn().mockResolvedValue({ id: 'bk-1', operationalStage: 'TUTOR_ASSIGNED' }), updateMany: jest.fn() },
      demoSession: {
        findMany: jest.fn().mockImplementation(({ where }: any) => Promise.resolve(sessions.filter((s) => !where.id || s.id === where.id))),
        update: jest.fn(),
      },
      demoBookingRescheduleHistory: { create: jest.fn() },
      demoOperationalStageHistory: { create: jest.fn() },
      demoRescheduleHistory: { create: jest.fn() },
    };
    const prisma: any = { $transaction: jest.fn((cb: (t: any) => unknown) => cb(tx)) };
    const service = new DemoService(prisma, { recordInTx: jest.fn() } as any, {} as any, {} as any, { add: jest.fn() } as any, {} as any);
    jest.spyOn(service, 'getDemoActorContext').mockResolvedValue({ isCompanyWide: true } as any);
    const overlap = jest.spyOn(service as any, 'checkOverlap').mockResolvedValue(undefined);
    const moved = () => Object.fromEntries(tx.demoSession.update.mock.calls.map(([a]: any) => [a.where.id, a.data]));
    return { service, tx, overlap, moved };
  };

  it('moves a one-subject demo to the new time and length, as before', async () => {
    const { service, moved, tx } = build([session('s1', 1, '10:00', '11:00', 60)]);
    await service.rescheduleDemo('demo-1', { scheduledAt: at('14:00').toISOString(), durationMinutes: 45, reason: 'Parent asked' } as any, { id: 'sales-1' } as any);
    expect(moved().s1).toMatchObject({ scheduledStart: at('14:00'), scheduledEnd: at('14:45'), durationMinutes: 45 });
    expect(tx.demo.update.mock.calls[0][0].data).toMatchObject({ scheduledAt: at('14:00'), durationMinutes: 45 });
  });

  it('moves the subjects of an older combined booking together, each keeping its own length and place', async () => {
    const { service, moved, overlap, tx } = build([session('s1', 1, '10:00', '12:00', 120), session('s2', 2, '12:00', '13:00', 60)]);
    await service.rescheduleDemo('demo-1', { scheduledAt: at('15:00').toISOString(), durationMinutes: 30, reason: 'Parent asked' } as any, { id: 'sales-1' } as any);
    expect(moved().s1).toMatchObject({ scheduledStart: at('15:00'), scheduledEnd: at('17:00'), durationMinutes: 120 });
    expect(moved().s2).toMatchObject({ scheduledStart: at('17:00'), scheduledEnd: at('18:00'), durationMinutes: 60 });
    // The whole span is checked for clashes, and the booking keeps its full length.
    expect(overlap).toHaveBeenCalledWith(tx, 'student-1', null, at('15:00'), at('18:00'), 'demo-1', 'bk-1');
    expect(tx.demo.update.mock.calls[0][0].data).toMatchObject({ scheduledAt: at('15:00'), durationMinutes: 180 });
    expect(tx.demoBooking.updateMany.mock.calls[0][0].data).toMatchObject({ scheduledDate: at('15:00'), totalDurationMin: 180 });
  });

  it('moves the subjects of a combined booking to another day without stacking them', async () => {
    const { service, moved } = build([session('s1', 1, '10:00', '11:00', 60), session('s2', 2, '11:00', '12:00', 60)]);
    await service.rescheduleDemo('demo-1', { scheduledAt: at('09:30', '2026-12-22').toISOString(), durationMinutes: 60, reason: 'Moved' } as any, { id: 'sales-1' } as any);
    expect(moved().s1.scheduledStart).toEqual(at('09:30', '2026-12-22'));
    expect(moved().s2.scheduledStart).toEqual(at('10:30', '2026-12-22'));
    expect(moved().s1.scheduledStart).not.toEqual(moved().s2.scheduledStart);
  });

  it('moves only the named subject when one session is chosen', async () => {
    const { service, moved } = build([session('s1', 1, '10:00', '11:00', 60), session('s2', 2, '11:00', '12:00', 60)]);
    await service.rescheduleDemo('demo-1', { scheduledAt: at('16:00').toISOString(), durationMinutes: 60, reason: 'Only maths', sessionId: 's2' } as any, { id: 'sales-1' } as any);
    expect(Object.keys(moved())).toEqual(['s2']);
    expect(moved().s2).toMatchObject({ scheduledStart: at('16:00'), scheduledEnd: at('17:00') });
  });
});
