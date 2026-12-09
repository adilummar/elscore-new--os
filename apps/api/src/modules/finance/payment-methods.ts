/**
 * How money was paid, one fixed list for every Finance form, so reports never split "UPI", "upi" and "GPay". The method is not the
 * account: a UPI payment still lands in one named bank account, which is recorded separately.
 */
export const PAYMENT_METHODS = ['Bank transfer', 'UPI', 'Cash', 'Card', 'Cheque', 'Other'] as const;
export type PaymentMethodName = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_MESSAGE = `must be one of: ${PAYMENT_METHODS.join(', ')}`;
