import { ForbiddenException } from '@nestjs/common';

import { EmployeeAttendanceController } from './employee-attendance.controller';

describe('attendance action failures', () => {
  const user = { id: 'u1' } as never;
  const controller = (checkIn: jest.Mock) => new EmployeeAttendanceController({ checkIn } as never);

  it('keeps a business refusal as it is', async () => {
    const refusal = new ForbiddenException('You already checked in today');
    await expect(controller(jest.fn().mockRejectedValue(refusal)).handleAction(user, 'CHECK_IN')).rejects.toBe(refusal);
  });

  it('never turns a fault into a reply that carries the stack; the shared filter answers it with a plain sentence', async () => {
    const fault = new TypeError('Cannot read properties of undefined');
    await expect(controller(jest.fn().mockRejectedValue(fault)).handleAction(user, 'CHECK_IN')).rejects.toBe(fault);
  });

  it('refuses an action it does not know in plain words', async () => {
    await expect(controller(jest.fn()).handleAction(user, 'JUMP')).rejects.toThrow('Refresh the page, then try again.');
  });
});
