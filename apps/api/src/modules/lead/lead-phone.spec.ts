import 'reflect-metadata';

import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { CreateLeadDto } from './dto/create-lead.dto';
import { LeadService } from './lead.service';
import { hasIncompleteNewPhone, INCOMPLETE_PHONE_MESSAGE, isCompletePhone } from './lead-phone';

describe('complete phone numbers', () => {
  it('needs every digit of the country', () => {
    for (const ok of ['+971501234567', '+919876543210', '+15551234567', '+97431234567', '+33612345678']) expect(isCompletePhone(ok)).toBe(true);
    for (const bad of ['+971501', '+971', '+9715012345678', '+91987654321', '501234567', 'abc', '', '+3361']) expect(isCompletePhone(bad)).toBe(false);
  });

  it('refuses a new lead with a part number in any phone box, and allows empty optional boxes', async () => {
    const errors = async (extra: object) => {
      const dto = plainToInstance(CreateLeadDto, { primaryPhone: '+971501234567', source: 'GOOGLE', ...extra }, { enableImplicitConversion: true });
      return (await validate(dto)).map((e) => e.property);
    };
    expect(await errors({})).toEqual([]);
    expect(await errors({ whatsappNumber: '', altPhone1: undefined })).toEqual([]);
    for (const field of ['primaryPhone', 'whatsappNumber', 'altPhone1', 'altPhone2']) expect(await errors({ [field]: '+971501' })).toEqual([field]);
    expect(await errors({ primaryPhone: '' })).toEqual(['primaryPhone']);
  });

  it('checks only changed numbers on an edit', () => {
    const saved = { primaryPhone: '9000123456', altPhone1: null, altPhone2: '7489123456' };
    expect(hasIncompleteNewPhone({ primaryPhone: '9000123456', altPhone1: '7489123456', altPhone2: '' }, saved)).toBe(false);
    expect(hasIncompleteNewPhone({}, saved)).toBe(false);
    expect(hasIncompleteNewPhone({ primaryPhone: '+971501' }, saved)).toBe(true);
    expect(hasIncompleteNewPhone({ whatsappNumber: '+971501' }, saved)).toBe(true);
    expect(hasIncompleteNewPhone({ primaryPhone: '' }, saved)).toBe(true);
  });

  it('does not save an edit with a part number', async () => {
    const prisma: any = {
      lead: { findUnique: jest.fn().mockResolvedValue({ id: 'lead-1', assignedToUserId: 'sales-1', primaryPhone: '+971501234567' }) },
      $transaction: jest.fn(),
    };
    const service = new LeadService(prisma, {} as any, {} as any, {} as any, {} as any);
    await expect(service.update('lead-1', { primaryPhone: '+971501' }, 'sales-1', false)).rejects.toThrow(INCOMPLETE_PHONE_MESSAGE);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
