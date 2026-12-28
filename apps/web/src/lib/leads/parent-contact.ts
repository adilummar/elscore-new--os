/** A phone box left with only the country code (for example "+971") holds no number. */
export function cleanPhone(phone: string | null | undefined): string {
  const value = (phone ?? '').trim();
  return /^\+\d{1,4}$/.test(value) ? '' : value;
}

/** Email is optional; when given it must look like an address. The API checks it again. */
export function emailError(email: string): string | null {
  const value = email.trim();
  return !value || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value) ? null : 'Enter a valid email, for example name@gmail.com';
}
