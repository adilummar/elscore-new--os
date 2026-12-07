import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { CreateDemoDto } from './demo.dto';

const base = {
  studentId: 's1',
  requirementId: 'r1',
  scheduledAt: '2030-01-01T10:00:00.000Z',
  durationMinutes: 30,
  classStartTime: '17:00',
  classEndTime: '18:30',
  teachingLanguage: 'English',
};

const errorsFor = async (over: Record<string, unknown>) =>
  (await validate(plainToInstance(CreateDemoDto, { ...base, ...over }))).map((e) => e.property);

describe('CreateDemoDto class schedule', () => {
  it('accepts valid HH:mm times, optional days and a language', async () => {
    expect(await errorsFor({ classDays: ['MON', 'WED'] })).toEqual([]);
    expect(await errorsFor({ classStartTime: '00:00', classEndTime: '23:59' })).toEqual([]);
  });

  it('rejects malformed times, bad days and a missing language', async () => {
    expect(await errorsFor({ classStartTime: '5pm' })).toContain('classStartTime');
    expect(await errorsFor({ classEndTime: '24:00' })).toContain('classEndTime');
    expect(await errorsFor({ classDays: ['FUNDAY'] })).toContain('classDays');
    expect(await errorsFor({ teachingLanguage: '' })).toContain('teachingLanguage');
  });
});
