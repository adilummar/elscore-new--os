import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';

import { PayExpenseDto } from '../../expenses/dto/expenses.dto';

import { ListBillsQueryDto, ListSubmissionsQueryDto, ResubmitPaymentDto, SubmitPaymentDto } from './income.dto';

const errors = <T extends object>(cls: new () => T, plain: Record<string, unknown>) =>
  validateSync(plainToInstance(cls, plain)).map((e) => e.property);

describe('income list filters', () => {
  it('accept calendar days and reject anything else', () => {
    expect(errors(ListBillsQueryDto, { from: '2026-12-01', to: '2026-12-31' })).toEqual([]);
    expect(errors(ListBillsQueryDto, { from: '1/12/2026' })).toEqual(['from']);
    expect(errors(ListSubmissionsQueryDto, { from: '2026-12-01', to: '2026-12-31', status: 'ALL' })).toEqual([]);
    expect(errors(ListSubmissionsQueryDto, { to: 'yesterday', status: 'LOST' })).toEqual(['status', 'to']);
  });

  it('accept bank or cash on a submitted payment, and nothing else', () => {
    const base = { amountReceived: '10.00', paymentDate: '2026-12-01', paymentMethod: 'Cash', idempotencyKey: 'k' };
    expect(errors(SubmitPaymentDto, { ...base, receivedInto: 'CASH' })).toEqual([]);
    expect(errors(SubmitPaymentDto, { ...base, receivedInto: 'WALLET' })).toEqual(['receivedInto']);
  });

  it('require bank or cash on every submitted or corrected payment', () => {
    const base = { amountReceived: '10.00', paymentDate: '2026-12-01', paymentMethod: 'UPI', idempotencyKey: 'k' };
    expect(errors(SubmitPaymentDto, base)).toEqual(['receivedInto']);
    expect(errors(ResubmitPaymentDto, { amountReceived: '10.00', paymentDate: '2026-12-01', paymentMethod: 'UPI' })).toEqual(['receivedInto']);
    expect(errors(ResubmitPaymentDto, { amountReceived: '10.00', paymentDate: '2026-12-01', paymentMethod: 'UPI', receivedInto: 'BANK' })).toEqual([]);
  });

  it('accept only the fixed payment methods', () => {
    const base = { amountReceived: '10.00', paymentDate: '2026-12-01', receivedInto: 'BANK', idempotencyKey: 'k' };
    expect(errors(SubmitPaymentDto, { ...base, paymentMethod: 'Bank transfer' })).toEqual([]);
    expect(errors(SubmitPaymentDto, { ...base, paymentMethod: 'upi' })).toEqual(['paymentMethod']);
    expect(errors(SubmitPaymentDto, { ...base, paymentMethod: 'GPay' })).toEqual(['paymentMethod']);
    const pay = { accountId: 'a', amount: '5.00', paidAt: '2026-12-01', idempotencyKey: 'k' };
    expect(errors(PayExpenseDto, { ...pay, method: 'Cheque' })).toEqual([]);
    expect(errors(PayExpenseDto, { ...pay, method: 'cash' })).toEqual(['method']);
  });
});
