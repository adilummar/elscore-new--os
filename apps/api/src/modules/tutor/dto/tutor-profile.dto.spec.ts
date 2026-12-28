import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';

import { validateAvailability } from '../tutor-availability';

import { ReplaceAvailabilityDto } from './tutor-profile.dto';

/** The same pipe settings as main.ts, so the test sees what the running API sees. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  transformOptions: { enableImplicitConversion: true },
});
const read = (body: unknown) => pipe.transform(body, { type: 'body', metatype: ReplaceAvailabilityDto }) as Promise<ReplaceAvailabilityDto>;

describe('ReplaceAvailabilityDto', () => {
  it('hands the time ranges to the rules exactly as they were sent', async () => {
    const windows = [1, 2, 3, 4, 5, 6, 0].map((day) => ({ day, start: '14:00', end: '23:00' }));
    const dto = await read({ windows });
    expect(validateAvailability(dto.windows)).toEqual({ ok: true, value: windows });
  });

  it('accepts an empty week and still lets the rules refuse an extra key', async () => {
    expect((await read({ windows: [] })).windows).toEqual([]);
    const extra = await read({ windows: [{ day: 1, start: '14:00', end: '23:00', note: 'x' }] });
    expect(validateAvailability(extra.windows).ok).toBe(false);
  });

  it('refuses windows that are not a list', async () => {
    await expect(read({ windows: 'Mondays' })).rejects.toThrow();
    await expect(read({})).rejects.toThrow();
  });
});
