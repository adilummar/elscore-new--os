/**
 * The one place that turns any failure (API, permission, signed out, network, form checks, server fault) into a short
 * plain sentence that says what happened and what to do next. It holds no browser or server code, so both use it.
 * Business messages the API writes ("This lead already has an open demo.") are kept; technical detail stays in the logs.
 */
import { PERMISSION_PHRASES } from './permission-phrases';

export const SIGNED_OUT_MESSAGE = 'You have been signed out. Refresh the page and sign in again.';
export const UNREACHABLE_MESSAGE = 'The system is not answering. Wait a minute, then try again.';
export const OFFLINE_MESSAGE = 'No connection. Check your internet, then try again.';
export const OUTDATED_PAGE_MESSAGE = 'This page is out of date. Refresh it, then try again.';
export const SERVER_FAULT_MESSAGE = 'Something went wrong on our side. Try again, or tell your administrator if it keeps happening.';
export const READ_ONLY_MESSAGE = 'You can only view here. Changes are not allowed.';
const NO_PERMISSION = 'You do not have permission to do this. Ask your manager for access.';

/** Form field names as people know them. Others are split into words: `parentPhone` reads "parent phone". */
const FIELD_NAMES: Record<string, string> = {
  dob: 'date of birth',
  dateOfBirth: 'date of birth',
  periodStart: 'start date',
  periodEnd: 'end date',
  scheduledAt: 'date and time',
  newScheduledAt: 'new date and time',
  startTime: 'start time',
  endTime: 'end time',
  durationMinutes: 'length in minutes',
  primaryPhone: 'phone number',
  offerHourlyRate: 'offer rate',
  roleIds: 'role',
  oldPassword: 'current password',
  iban: 'IBAN',
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function fieldName(path: string): string {
  const key = path.split('.').filter((part) => !/^\d+$/.test(part)).pop() ?? path;
  if (FIELD_NAMES[key]) return FIELD_NAMES[key];
  const words = key.replace(/Ids?$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().trim();
  return words || 'form';
}

/** The API's form checker writes "firstName should not be empty". Null when the text is not one of its sentences. */
function plainFieldProblem(message: string): { field: string; text: string } | null {
  const extra = /^property (\S+) should not exist$/i.exec(message);
  if (extra) return { field: '', text: OUTDATED_PAGE_MESSAGE };
  const match = /^(?:each value in )?([a-z]\w*(?:\.\w+)*) ((?:should|must|has|is|are|contains?)\b.*)$/.exec(message);
  if (!match) return null;
  const rule = match[2];
  const name = fieldName(match[1]);
  const amount = /(-?\d+(?:\.\d+)?)/.exec(rule)?.[1];
  const problem = (): string | null => {
    if (/^should not be (empty|null or undefined)/.test(rule)) return `Enter the ${name}.`;
    if (/be an email$/.test(rule)) return 'Enter a valid email address.';
    if (/longer than or equal to \d+ and shorter/.test(rule)) return `Check the length of the ${name}.`;
    if (/longer than or equal to/.test(rule)) return `The ${name} needs at least ${amount} characters.`;
    if (/shorter than or equal to/.test(rule)) return `The ${name} can have at most ${amount} characters.`;
    if (/not be less than/.test(rule)) return `The ${name} must be ${amount} or more.`;
    if (/not be greater than/.test(rule)) return `The ${name} must be ${amount} or less.`;
    if (/positive number/.test(rule)) return `The ${name} must be more than 0.`;
    if (/integer number/.test(rule)) return `The ${name} must be a whole number.`;
    if (/ISO 8601|Date instance|date string|valid (real )?(calendar )?date/i.test(rule)) return `Choose a valid ${name}.`;
    if (/UUID|following values/i.test(rule)) return `Choose the ${name} from the list.`;
    if (/at least \d+ elements/.test(rule)) return `Choose at least ${amount} for ${name}.`;
    if (/no more than \d+ elements/.test(rule)) return `Choose at most ${amount} for ${name}.`;
    if (/URL address/.test(rule)) return `The ${name} must be a full web link.`;
    if (/number string|decimal number|conforming to the specified constraints/.test(rule)) return `The ${name} must be a number.`;
    if (/be (a string|an array|an object|a boolean value|either object or array|a valid enum value)$/.test(rule)) return `Check the ${name}.`;
    if (/regular expression/.test(rule)) return `The ${name} is not written correctly.`;
    return null;
  };
  const text = problem();
  return text ? { field: match[1], text } : null;
}

const MAX_PROBLEMS = 3;

/** One sentence per field, at most three: a field that is empty also fails its other checks, and that is noise. */
function plainFieldProblems(messages: string[]): string {
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const message of messages) {
    const problem = plainFieldProblem(message.trim());
    const key = problem ? problem.field : message;
    if (seen.has(key)) continue;
    seen.add(key);
    const text = problem?.text ?? tidy(message);
    if (!texts.includes(text)) texts.push(text);
  }
  if (texts.length <= MAX_PROBLEMS) return texts.join(' ');
  return `${texts.slice(0, MAX_PROBLEMS).join(' ')} Then check the other fields.`;
}

/** Words the API uses that people here do not. */
const PLAINER: Array<[RegExp, string]> = [
  [/^Access denied\. (?=\S)/, ''],
  [/^Self-[a-z]+ is not permitted: ([a-z])/, '$1'],
  [/\bnon-empty /g, ''],
  [/[;:] reload(?: and retry)?\.?$/, '. Refresh the page and try again.'],
  [/\bin terminal status\b/g, 'that is already'],
  [/\bterminal (demo|state)\b/g, 'finished $1'],
  [/\blifecycle status\b/g, 'status'],
  [/^Cannot transition /, 'Cannot change '],
  [/\bstatus transition\b/g, 'status change'],
  [/ \(remainingFundsNote\)/, ''],
  [/^MIME type spoofing.*$/, 'This file is not the type its name says. Choose another file.'],
  [/^File content does not match any allowed.*$/, 'This file type is not accepted. Use a PDF, PNG, JPEG or WebP file.'],
  [/^Idempotency key.*$/, 'This was already saved. Refresh the page to see it.'],
  [/^(Access to path outside|That path is outside|Invalid storage destination).*$/, 'This file could not be opened. Tell your administrator.'],
];
const ROLE_NAMES: Record<string, string> = { CO_FOUNDER: 'Co-Founder', HR_ASSISTANT: 'HR Assistant', HR_EXECUTIVE: 'HR Executive', HR_MANAGER: 'HR Manager', HR_HEAD: 'HR Head', SALES_HEAD: 'Sales Head' };

const RECORD_ID = String.raw`(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22,27}|c[a-z0-9]{20,})`;
const STATUS_WORDS = 'ACTIVE|INACTIVE|PENDING|APPROVED|REJECTED|CANCELLED|COMPLETED|SCHEDULED|ASSIGNED|ACCEPTED|SENT|EXPIRED|PROBATION|SUBMITTED|VERIFIED|FINALIZED|DRAFT|PAID|CLOSED|OPEN|RETURNED|TERMINATED|RESIGNED|SUSPENDED|OVERDUE|LOST|JUNK|ENROLLED';

/** Takes record numbers and system codes out of a sentence the API wrote, and leaves the rest as it is. */
function tidy(message: string): string {
  const text = PLAINER.reduce((said, [from, to]) => said.replace(from, to), message.trim());
  if (/^cannot (get|post|put|patch|delete) \//i.test(text)) return OUTDATED_PAGE_MESSAGE;
  const missing = new RegExp(`^(?:the )?([a-z][a-z ]{1,40}?)(?: with id)?(?: ['"]?${RECORD_ID}['"]?)? (?:was |could )?not (?:be )?found(?: for case ${RECORD_ID})?\\.?$`, 'i').exec(text);
  if (missing && !/^(that|this|one or more|no)\b/i.test(missing[1])) {
    const what = missing[1].replace(/ with id$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    return `This ${/^(PIP|HR)\b/.test(what) ? what : what.toLowerCase()} could not be found. Refresh the page and try again.`;
  }
  return text
    .replace(new RegExp(`\\s*['"(]?${RECORD_ID}['")]?`, 'gi'), '')
    .replace(/\s*\(status: ([A-Z_]+)\)/g, ' ($1)')
    .replace(/'([A-Z][A-Z_]+)'/g, '$1')
    .replace(/\b[A-Z]{2,}(?:_[A-Z]+)+\b/g, (code) => ROLE_NAMES[code] ?? code.replace(/_/g, ' ').toLowerCase())
    .replace(new RegExp(`\\b(?:${STATUS_WORDS})\\b`, 'g'), (code) => code.toLowerCase())
    .replace(/\b[a-z]+(?:[A-Z][a-z0-9]+)+\b/g, fieldName)
    .replace(/^[a-z]/, (first) => first.toUpperCase());
}

function plainRefusal(message: string): string {
  if (/read-only|mutation operations/i.test(message)) return READ_ONLY_MESSAGE;
  if (/password change required/i.test(message)) return 'Set your own password first, then try again.';
  const codes = /^Access denied\. Required permissions?(?: \(any\))?: (.+)$/i.exec(message.trim());
  if (codes) {
    const phrases = codes[1].split(',').map((code) => PERMISSION_PHRASES[code.trim()] ?? 'do this');
    return `You do not have permission to ${Array.from(new Set(phrases)).join(' or ')}. Ask your manager for access.`;
  }
  if (!message || /^(forbidden( resource)?|access denied\.?|user identity not found.*|insufficient permissions?\.?)$/i.test(message.trim())) return NO_PERMISSION;
  return tidy(message);
}

const EMPTY_REPLY = /^(bad request|not found|conflict|unprocessable entity|error|api error: \d+|http exception|bad request exception|validation failed.*|unexpected (token|end).*)$/i;

/** The sentence for an API reply that was not a success. */
export function plainApiMessage(status: number, message?: string | string[] | null): string {
  if (status === 401) return typeof message === 'string' && /account is not active/i.test(message) ? message : SIGNED_OUT_MESSAGE;
  if (status === 0 || status === 502 || status === 503 || status === 504) return UNREACHABLE_MESSAGE;
  if (status >= 500) return SERVER_FAULT_MESSAGE;
  if (status === 408) return 'This took too long. Try again.';
  if (status === 413) return 'This file is too big. Choose a smaller one.';
  if (status === 429) return 'Too many tries. Wait a minute, then try again.';
  const list = (Array.isArray(message) ? message : [message ?? '']).filter((item): item is string => typeof item === 'string' && !!item.trim());
  if (status === 403) return plainRefusal(list.join(' '));
  if (!list.length || (list.length === 1 && EMPTY_REPLY.test(list[0].trim()))) {
    if (status === 404) return 'This record could not be found. Refresh the page and try again.';
    if (status === 409) return 'This was changed by someone else. Refresh the page and try again.';
    return 'Some details are missing or wrong. Check the form and try again.';
  }
  return plainFieldProblems(list);
}

/** A refused sign-in. The API answers 401 both for a wrong password and for an account that may not sign in. */
export function signInProblem(status: number, message?: unknown): string {
  const text = typeof message === 'string' ? message.trim() : '';
  if (status !== 401) return plainApiMessage(status, text);
  return !text || /^(invalid (email|credentials)|unauthorized)/i.test(text) ? 'The email or password is wrong. Try again.' : text;
}

/**
 * Next.js replaces the message of an error that leaves the server in a production build, but keeps its `digest`.
 * Carrying the plain sentence there is what lets every screen, and the error page, still show it.
 */
const DIGEST_PREFIX = 'PLAIN|';

export class ApiError extends Error {
  readonly digest: string;
  readonly status: number;
  readonly code?: string;
  readonly blockers?: string[];

  constructor(status: number, message?: string | string[] | null, extra: { code?: string; blockers?: string[] } = {}) {
    super(plainApiMessage(status, message));
    this.name = 'ApiError';
    this.status = status;
    if (extra.code) this.code = extra.code;
    if (extra.blockers) this.blockers = extra.blockers;
    this.digest = `${DIGEST_PREFIX}${status}|${this.message}`;
  }
}

function carried(digest: unknown): { status: number; message: string } | null {
  if (typeof digest !== 'string' || !digest.startsWith(DIGEST_PREFIX)) return null;
  const match = /^(\d+)\|([\s\S]+)$/.exec(digest.slice(DIGEST_PREFIX.length));
  return match ? { status: Number(match[1]), message: match[2] } : null;
}

/** The API status behind an error, also after it crossed from the server to the browser. Null when it had none. */
export function errorStatus(error: unknown): number | null {
  const e = (error ?? {}) as { status?: unknown; digest?: unknown };
  return carried(e.digest)?.status ?? (typeof e.status === 'number' ? e.status : null);
}

const NETWORK = /failed to fetch|fetch failed|load failed|network ?error|network request failed|ECONN|ENOTFOUND|ETIMEDOUT|socket hang up/i;
const OUTDATED = /failed to find server action|loading (css )?chunk|dynamically imported module/i;
const TECHNICAL = /server components render|of (undefined|null)|is not (defined|a function|iterable|valid json)|unexpected (token|end|response)|prisma|jwt|\bat \w+\.\w+ \(|^\w*(Type|Syntax|Reference|Range)Error|^(undefined|null|\[object)/i;

/**
 * The sentence to show for anything that was thrown. `fallback` says what did not work ("Could not save the lead.") and
 * is used when the error itself has nothing a person can use.
 */
export function plainError(error: unknown, fallback?: string): string {
  const own = fallback ? (/try again|refresh|\?$/i.test(fallback) ? fallback : `${fallback.replace(/\.$/, '')}. Try again.`) : SERVER_FAULT_MESSAGE;
  const e = (typeof error === 'string' ? { message: error } : error ?? {}) as { message?: unknown; status?: unknown; digest?: unknown };
  const sent = carried(e.digest);
  if (sent) return sent.status === 500 ? own : sent.message;
  const message = typeof e.message === 'string' ? e.message.trim() : '';
  if (message === 'UNAUTHORIZED') return SIGNED_OUT_MESSAGE;
  if (typeof e.status === 'number') return e.status === 500 ? own : plainApiMessage(e.status, message);
  if (NETWORK.test(message)) return typeof window === 'undefined' ? UNREACHABLE_MESSAGE : OFFLINE_MESSAGE;
  if (OUTDATED.test(message)) return OUTDATED_PAGE_MESSAGE;
  if (!message || EMPTY_REPLY.test(message) || TECHNICAL.test(message)) return own;
  if (/^access denied|read-only access|^forbidden/i.test(message)) return plainRefusal(message);
  return plainFieldProblem(message)?.text ?? tidy(message);
}
