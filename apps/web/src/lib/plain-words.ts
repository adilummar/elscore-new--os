/** Words that keep their own spelling when a code is written out. */
const KEEP: Record<string, string> = Object.fromEntries(
  ['HR', 'CEO', 'IT', 'UPI', 'INR', 'AED', 'ID', 'KYC', 'PDF', 'CV', 'OS', 'UAE', 'IB', 'CBSE', 'ICSE', 'IGCSE', 'IELTS', 'SLA', 'WFH', 'WhatsApp', 'LinkedIn', 'YouTube', 'EL SCORE']
    .map((word) => [word.toUpperCase(), word]),
);

const CODE = /^[A-Z][A-Z0-9]*(_+[A-Z0-9]+)*$/;

function write(code: string): string {
  const words = code.split(/_+/).map((w) => KEEP[w] ?? w.toLowerCase()).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * A stored code as people read it: "PENDING_APPROVAL" is shown as "Pending approval".
 * Text that is not a code, such as a name or "Google Ads", is left as it is.
 */
export function plainWords<T>(value: T): T extends string ? string : T;
export function plainWords(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (CODE.test(text)) return write(text);
  if (/^[a-z][a-z0-9]*(_+[a-z0-9]+)+$/.test(text)) return write(text.toUpperCase());
  return value;
}

/** An API message with any code inside it written as words: "Only offers in PENDING_APPROVAL status" becomes "Only offers in pending approval status". */
export function plainMessage(message: string): string {
  if (!/\s/.test(message.trim())) return message;
  return message
    .replace(/'([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*)'/g, (_, code: string) => `"${write(code)}"`)
    .replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, (code) => code.split('_').map((w) => KEEP[w] ?? w.toLowerCase()).join(' '));
}
