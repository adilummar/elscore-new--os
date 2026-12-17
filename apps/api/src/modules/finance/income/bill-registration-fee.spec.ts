import { BadRequestException } from '@nestjs/common';
import { BillSourceDepartment } from '@prisma/client';

import { ACADEMICS_REGISTRATION_FEE_MESSAGE, assertNoRegistrationFeeFromAcademics } from './bill.service';

describe('Mentoring (Academics) bills carry no registration fee', () => {
  it('refuses a registration fee line on an Academics bill', () => {
    expect(() =>
      assertNoRegistrationFeeFromAcademics(BillSourceDepartment.ACADEMICS, [{ type: 'TUITION' }, { type: 'REGISTRATION_FEE' }]),
    ).toThrow(new BadRequestException(ACADEMICS_REGISTRATION_FEE_MESSAGE));
  });

  it('allows tuition and other lines on an Academics bill', () => {
    expect(() => assertNoRegistrationFeeFromAcademics(BillSourceDepartment.ACADEMICS, [{ type: 'TUITION' }, { type: 'OTHER' }])).not.toThrow();
  });

  it('still lets Sales bill the registration fee with the first payment', () => {
    expect(() => assertNoRegistrationFeeFromAcademics(BillSourceDepartment.SALES, [{ type: 'REGISTRATION_FEE' }, { type: 'TUITION' }])).not.toThrow();
  });
});
