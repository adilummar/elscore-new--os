import 'reflect-metadata';

import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { CreateLeadDto } from './dto/create-lead.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';

describe.each([['create', CreateLeadDto], ['update', UpdateLeadDto]])('Lead email on %s', (_name, Dto: any) => {
  const parse = (email?: unknown) => {
    const dto: any = plainToInstance(Dto, { primaryPhone: '+971501234567', source: 'GOOGLE', email }, { enableImplicitConversion: true });
    return { dto, errors: validateSync(dto).map((e) => e.property) };
  };

  it('is optional, and an empty box clears it', () => {
    expect(parse().errors).toEqual([]);
    expect(parse('  ')).toMatchObject({ dto: { email: null }, errors: [] });
  });

  it('trims a real address and refuses anything else', () => {
    expect(parse(' Parent@gmail.com ')).toMatchObject({ dto: { email: 'Parent@gmail.com' }, errors: [] });
    expect(parse('parent').errors).toEqual(['email']);
  });
});
