import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { LeadService } from './lead.service';

function setup(status: string, isArchived = false) {
  const tx = {
    lead: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'lead-1', status, isArchived, assignedToUserId: 'u-1' }),
      update: jest.fn().mockResolvedValue({ id: 'lead-1' }),
    },
  };
  const prisma = {
    lead: { findUnique: jest.fn().mockResolvedValue({ assignedToUserId: 'u-1' }) },
    $transaction: jest.fn((fn: (t: unknown) => unknown) => Promise.resolve(fn(tx))),
  };
  const audit = { recordInTx: jest.fn().mockResolvedValue(undefined) };
  const service = new LeadService(prisma as any, audit as any, {} as any, {} as any, {} as any);
  return { service, tx, audit };
}

describe('archiving a lead', () => {
  it.each(['ENROLLED', 'PAID'])('refuses a lead that is %s and changes nothing', async (status) => {
    const { service, tx, audit } = setup(status);
    await expect(service.setArchive('lead-1', true, 'head', true)).rejects.toThrow(new BadRequestException('An enrolled lead cannot be archived.'));
    expect(tx.lead.update).not.toHaveBeenCalled();
    expect(audit.recordInTx).not.toHaveBeenCalled();
  });

  it.each(['NEW', 'DEMO_COMPLETED', 'LOST', 'NOT_INTERESTED', 'JUNK'])('archives a lead that is %s and records it', async (status) => {
    const { service, tx, audit } = setup(status);
    await service.setArchive('lead-1', true, 'head', true);
    // Saved only while the status is still the one that was checked.
    expect(tx.lead.update).toHaveBeenCalledWith({ where: { id: 'lead-1', status }, data: { isArchived: true, archivedAt: expect.any(Date), archivedByUserId: 'head' } });
    expect(audit.recordInTx).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: 'lead-1', action: 'ARCHIVE', actorUserId: 'head' }));
  });
});

describe('unarchiving a lead', () => {
  // ENROLLED: leads archived before the rule must be able to come back.
  it.each(['NEW', 'LOST', 'ENROLLED', 'PAID'])('brings a lead that is %s back with its status and owner, and records it', async (status) => {
    const { service, tx, audit } = setup(status, true);
    await service.setArchive('lead-1', false, 'head', true);
    // Only the archive fields are written, so status and owner stay as they were.
    expect(tx.lead.update.mock.calls[0][0].data).toEqual({ isArchived: false, archivedAt: null, archivedByUserId: null });
    expect(audit.recordInTx).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: 'lead-1', action: 'UNARCHIVE', actorUserId: 'head' }));
  });

  it('refuses someone who cannot open the lead', async () => {
    const { service, tx } = setup('NEW', true);
    await expect(service.setArchive('lead-1', false, 'other', false)).rejects.toThrow(ForbiddenException);
    expect(tx.lead.update).not.toHaveBeenCalled();
  });
});
