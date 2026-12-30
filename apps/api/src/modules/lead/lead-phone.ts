import { registerDecorator, ValidationOptions } from 'class-validator';

/** Digits after the country code. Keep in step with COUNTRIES in the web's PhoneInput.tsx. */
const DIGITS_AFTER_CODE: Record<string, number> = {
  '+971': 9, '+973': 8, '+962': 9, '+965': 8, '+968': 8, '+974': 8, '+966': 9,
  '+91': 10, '+20': 10, '+92': 10, '+44': 10,
  '+1': 10,
};
const CODES = Object.keys(DIGITS_AFTER_CODE).sort((a, b) => b.length - a.length);

export const INCOMPLETE_PHONE_MESSAGE = 'Enter the full phone number with its country code';

/** A number someone can call: "+", the country code and all its digits. Other countries need 7 to 15 digits in all. */
export function isCompletePhone(phone: unknown): boolean {
  if (typeof phone !== 'string' || !/^\+\d+$/.test(phone)) return false;
  const code = CODES.find((c) => phone.startsWith(c));
  return code ? phone.length === code.length + DIGITS_AFTER_CODE[code]! : phone.length >= 8 && phone.length <= 16;
}

/** Refuses a part number. An empty optional box is fine; the main phone has its own required rule. */
export function IsCompletePhone(options?: ValidationOptions) {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isCompletePhone',
      target: target.constructor,
      propertyName,
      options: { message: INCOMPLETE_PHONE_MESSAGE, ...options },
      validator: { validate: (value: unknown) => value === '' || value === null || value === undefined || isCompletePhone(value) },
    });
}

const PHONE_FIELDS = ['primaryPhone', 'whatsappNumber', 'altPhone1', 'altPhone2'] as const;
type LeadPhones = Partial<Record<(typeof PHONE_FIELDS)[number], string | null>>;

/** On an edit only a changed number is checked, so a lead saved earlier with an odd number can still be edited. */
export function hasIncompleteNewPhone(changes: LeadPhones, saved: LeadPhones | null): boolean {
  const known = new Set(PHONE_FIELDS.map((f) => saved?.[f]).filter(Boolean));
  return PHONE_FIELDS.some((f) => {
    const value = changes[f];
    if (value === undefined || (value && known.has(value))) return false;
    return value ? !isCompletePhone(value) : f === 'primaryPhone';
  });
}
