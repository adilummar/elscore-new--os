import { BadRequestException } from '@nestjs/common';
import { DemoStatus } from '@prisma/client';

import { DemoService, assertDemoStarted } from './demo.service';

/**
 * Staging walk-through 2026-12-12: a demo booked for 14 Dec was completed on 12 Dec. A demo can be completed or marked a
 * no-show only once it has started.
 */
describe('a demo cannot be completed or marked a no-show before it starts', () => {
  const now = new Date('2026-12-12T08:00:00Z');

  it('assertDemoStarted refuses a future start and allows a past or unknown one', () => {
    expect(() => assertDemoStarted('2026-12-14T04:30:00Z', 'completed', now)).toThrow(BadRequestException);
    expect(() => assertDemoStarted('2026-12-14T04:30:00Z', 'completed', now)).toThrow(/has not started yet.*Mon, 14 Dec, 8:30 AM UAE \(10:00 AM IST\)/);
    expect(() => assertDemoStarted('2026-12-12T07:59:00Z', 'completed', now)).not.toThrow();
    expect(() => assertDemoStarted(null, 'completed', now)).not.toThrow();
  });

  const serviceFor = (demo: Record<string, unknown>, session?: Record<string, unknown>) => {
    const prisma: any = {
      demo: { findUnique: jest.fn().mockResolvedValue(demo) },
      demoBooking: { findFirst: jest.fn().mockResolvedValue({ id: 'bk-1', coordinatorId: 'coord-1' }) },
      demoSession: { findUnique: jest.fn().mockResolvedValue(session ?? null) },
      $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
    };
    const service = new DemoService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any);
    jest.spyOn(service, 'getDemoActorContext').mockResolvedValue({ isCompanyWide: true } as any);
    return service;
  };
  const future = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);

  it('refuses completing a demo that has not started', async () => {
    const service = serviceFor({ id: 'd1', status: DemoStatus.ASSIGNED, tutorId: 'tutor-1', scheduledAt: future });
    await expect(service.completeDemo('d1', { rating: 4 } as any, { id: 'coord-1' } as any)).rejects.toThrow(/has not started yet, so it cannot be completed/);
  });

  it('refuses a no-show before the demo, and judges one subject session by its own start', async () => {
    const service = serviceFor({ id: 'd1', status: DemoStatus.ASSIGNED, tutorId: 'tutor-1', scheduledAt: new Date('2020-01-01') }, { scheduledStart: future });
    await expect(service.markNoShow('d1', { sessionId: 's2', reason: 'x' } as any, { id: 'coord-1' } as any)).rejects.toThrow(/cannot be marked as a no-show/);
  });
});
