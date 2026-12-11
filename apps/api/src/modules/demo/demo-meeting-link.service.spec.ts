import { ConflictException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { CreateDemoMeetingLinkDto, DemoMeetingLinkService, platformOf } from './demo-meeting-link.service';

/** Saved meeting links managed by the Demo Head (owner decision 2026-12-11). */
describe('DemoMeetingLinkService', () => {
  const link = (over: Record<string, unknown> = {}) => ({
    id: 'ml-1', name: 'Link 1', url: 'https://meet.google.com/abc-defg-hij', platform: 'GOOGLE_MEET', isActive: true, ...over,
  });

  const build = (clash: unknown = null) => {
    const prisma: any = {
      $transaction: jest.fn((cb: (tx: any) => unknown) => cb(prisma)),
      demoMeetingLink: {
        findMany: jest.fn().mockResolvedValue([link({ id: 'a', name: 'Link 10' }), link({ id: 'b', name: 'Link 2', isActive: false }), link({ id: 'c', name: 'Link 2' })]),
        findFirst: jest.fn().mockResolvedValue(clash),
        findUnique: jest.fn().mockResolvedValue(link()),
        create: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ id: 'new', isActive: true, ...data })),
        update: jest.fn().mockImplementation(({ data }: any) => Promise.resolve({ ...link(), ...data })),
      },
    };
    const audit = { recordInTx: jest.fn() };
    return { service: new DemoMeetingLinkService(prisma, audit as any), prisma, audit };
  };

  it('lists active links in natural order (Link 2 before Link 10), switched-off ones last', async () => {
    const { service } = build();
    const rows = await service.list(true);
    expect(rows.map((r) => `${r.name}${r.isActive ? '' : ' (off)'}`)).toEqual(['Link 2', 'Link 10', 'Link 2 (off)']);
  });

  it('shows only active links unless asked for all', async () => {
    const { service, prisma } = build();
    await service.list(false);
    expect(prisma.demoMeetingLink.findMany).toHaveBeenCalledWith({ where: { isActive: true } });
  });

  it('adds a link, works out the platform from the address, and audits it', async () => {
    const { service, prisma, audit } = build();
    await service.create({ name: 'Link 3', url: 'https://us02web.zoom.us/j/123' }, 'head-1');
    expect(prisma.demoMeetingLink.create).toHaveBeenCalledWith({
      data: { name: 'Link 3', url: 'https://us02web.zoom.us/j/123', platform: 'ZOOM', createdByUserId: 'head-1' },
    });
    expect(audit.recordInTx).toHaveBeenCalledWith(prisma, expect.objectContaining({ action: 'DEMO_MEETING_LINK_CREATED', actorUserId: 'head-1' }));
  });

  it('refuses two active links with the same name', async () => {
    const { service, prisma } = build({ id: 'other' });
    await expect(service.create({ name: 'link 1', url: 'https://meet.google.com/x' }, 'head-1')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.demoMeetingLink.create).not.toHaveBeenCalled();
  });

  it('edits the address, saving only what changed with the old value in the audit', async () => {
    const { service, prisma, audit } = build();
    await service.update('ml-1', { url: 'https://meet.google.com/new-room-xyz' }, 'head-1');
    expect(prisma.demoMeetingLink.update).toHaveBeenCalledWith({
      where: { id: 'ml-1' },
      data: { url: 'https://meet.google.com/new-room-xyz', updatedByUserId: 'head-1' },
    });
    expect(audit.recordInTx).toHaveBeenCalledWith(prisma, expect.objectContaining({
      action: 'DEMO_MEETING_LINK_UPDATED',
      oldValue: { url: 'https://meet.google.com/abc-defg-hij' },
      newValue: { url: 'https://meet.google.com/new-room-xyz' },
    }));
  });

  it('switches a link off instead of deleting it', async () => {
    const { service, prisma } = build();
    await service.update('ml-1', { isActive: false }, 'head-1');
    expect(prisma.demoMeetingLink.update).toHaveBeenCalledWith({ where: { id: 'ml-1' }, data: { isActive: false, updatedByUserId: 'head-1' } });
  });

  it('reports an unknown link', async () => {
    const { service, prisma } = build();
    prisma.demoMeetingLink.findUnique.mockResolvedValue(null);
    await expect(service.update('nope', { name: 'X' }, 'head-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('needs a name and a full https address', () => {
    const errors = (body: object) => validateSync(plainToInstance(CreateDemoMeetingLinkDto, body)).map((e) => e.property);
    expect(errors({ name: '  ', url: 'meet.google.com/abc' })).toEqual(['name', 'url']);
    expect(errors({ name: 'Link 1', url: 'https://meet.google.com/abc-defg-hij' })).toEqual([]);
  });

  it('knows the common platforms', () => {
    expect(platformOf('https://meet.google.com/a')).toBe('GOOGLE_MEET');
    expect(platformOf('https://teams.microsoft.com/l/x')).toBe('TEAMS');
    expect(platformOf('https://example.com/room', 'OTHER')).toBe('OTHER');
  });
});
