import { COUNTRIES } from '@/components/ui/PhoneInput';

/** Keep these in step with lead-bulk.dto.ts on the API. */
export const MAX_IMPORT_FILE = 1000;
const MAX_IMPORT_BATCH = 50;

export const SOURCES: Record<string, string> = {
  META_FACEBOOK: 'Facebook', INSTAGRAM: 'Instagram', GOOGLE: 'Google', WEBSITE: 'Website', REFERRAL: 'Referral', DIRECT: 'Direct',
};
const SOURCE_WORDS: Record<string, string> = {
  facebook: 'META_FACEBOOK', fb: 'META_FACEBOOK', meta: 'META_FACEBOOK', metafacebook: 'META_FACEBOOK', instagram: 'INSTAGRAM', ig: 'INSTAGRAM', insta: 'INSTAGRAM',
  google: 'GOOGLE', googleads: 'GOOGLE', website: 'WEBSITE', web: 'WEBSITE', referral: 'REFERRAL', reference: 'REFERRAL', direct: 'DIRECT',
};

export const TEMPLATE = 'Parent name,Phone,WhatsApp,Email,Source,Student name,Note\r\nExample Parent,+971501234567,,parent@example.com,Facebook,Example Student,Wants Maths for Grade 8\r\n';

export interface ImportRow {
  firstName: string;
  primaryPhone: string;
  whatsappNumber: string;
  email: string;
  source: string;
  studentName: string;
  note: string;
}
export interface PreparedRow {
  /** The line in the file, counting the headings as line 1 and leaving out empty lines. */
  line: number;
  row: ImportRow;
  problem: string | null;
}

type Column = keyof ImportRow | 'lastName';
const HEADINGS: Record<Column, string[]> = {
  firstName: ['parentname', 'name', 'fullname', 'parent', 'leadname', 'firstname', 'parentfirstname', 'customername', 'contactname'],
  lastName: ['lastname', 'surname', 'parentlastname'],
  primaryPhone: ['phone', 'phonenumber', 'mobile', 'mobilenumber', 'mobileno', 'phoneno', 'contact', 'contactnumber', 'contactno', 'number', 'primaryphone', 'parentphone'],
  whatsappNumber: ['whatsapp', 'whatsappnumber', 'whatsappno', 'whatsappphone'],
  email: ['email', 'emailaddress', 'emailid', 'mail', 'gmail', 'parentemail'],
  source: ['source', 'leadsource', 'platform'],
  studentName: ['studentname', 'student', 'childname', 'child', 'kidname', 'nameofstudent', 'nameofchild'],
  note: ['note', 'notes', 'remark', 'remarks', 'comment', 'comments', 'requirement', 'requirements'],
};
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** A full number with "+", or null. Without a country code it is read as a number of the chosen country. */
export function readPhone(text: string, dialCode: string): string | null {
  const cleaned = text.replace(/^p:/i, '').replace(/[\s\-().\u00a0\u200b-\u200f\u202a-\u202e]/g, '').replace(/^'/, '').replace(/^00/, '+');
  if (!/^\+?\d+$/.test(cleaned)) return null;
  const country = COUNTRIES.find((c) => c.dialCode === dialCode)!;
  const complete = (full: string) => {
    const known = [...COUNTRIES].sort((a, b) => b.dialCode.length - a.dialCode.length).find((c) => full.startsWith(c.dialCode));
    return known ? full.length === known.dialCode.length + known.subscriberDigits : null;
  };
  if (cleaned.startsWith('+')) return complete(cleaned) ?? (cleaned.length >= 8 && cleaned.length <= 16) ? cleaned : null;
  const local = cleaned.replace(/^0/, '');
  if (local.length === country.subscriberDigits) return dialCode + local;
  return complete(`+${cleaned}`) ? `+${cleaned}` : null;
}

export function prepareRows(table: string[][], options: { dialCode: string; source: string }): PreparedRow[] {
  const headings = (table[0] ?? []).map(plain);
  const at = {} as Record<Column, number>;
  for (const column of Object.keys(HEADINGS) as Column[]) {
    at[column] = headings.findIndex((h) => HEADINGS[column].includes(h));
  }
  if (at.primaryPhone < 0) throw new Error('No phone column found. The first line must have headings, one of them "Phone".');
  if (table.length < 2) throw new Error('The file has headings but no leads.');
  if (table.length - 1 > MAX_IMPORT_FILE) throw new Error(`The file has ${table.length - 1} leads. Import up to ${MAX_IMPORT_FILE} at a time.`);

  const seen = new Map<string, number>();
  return table.slice(1).map((cells, i) => {
    const cell = (c: Column) => (at[c] < 0 ? '' : cells[at[c]] ?? '');
    const line = i + 2;
    const phone = readPhone(cell('primaryPhone'), options.dialCode);
    const whatsapp = cell('whatsappNumber') && readPhone(cell('whatsappNumber'), options.dialCode);
    const source = cell('source') ? SOURCE_WORDS[plain(cell('source'))] : options.source;
    const row: ImportRow = {
      firstName: [cell('firstName'), cell('lastName')].filter(Boolean).join(' '),
      primaryPhone: phone ?? cell('primaryPhone'),
      whatsappNumber: whatsapp || cell('whatsappNumber'),
      email: cell('email'), source: source ?? cell('source'), studentName: cell('studentName'), note: cell('note'),
    };
    const problem =
      !cell('primaryPhone') ? 'Phone number missing'
      : !phone ? 'Phone number is not complete'
      : seen.has(phone) ? `Same number as line ${seen.get(phone)}`
      : whatsapp === null ? 'WhatsApp number is not complete'
      : row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email) ? 'Email address is not valid'
      : !source ? `Unknown source "${cell('source')}"`
      : row.firstName.length > 100 || row.studentName.length > 100 ? 'Name is too long'
      : row.note.length > 1000 ? 'Note is longer than 1000 letters'
      : null;
    if (phone && !seen.has(phone)) seen.set(phone, line);
    return { line, row, problem };
  });
}

/** Small groups: the server takes 50 lines and 100 KB in one request. */
export function batches<T extends { row: ImportRow }>(rows: T[]): T[][] {
  const out: T[][] = [];
  let size = 0;
  for (const r of rows) {
    const bytes = new TextEncoder().encode(JSON.stringify(r.row)).length + 1;
    const last = out[out.length - 1];
    if (!last || last.length >= MAX_IMPORT_BATCH || size + bytes > 80_000) { out.push([r]); size = bytes; }
    else { last.push(r); size += bytes; }
  }
  return out;
}
