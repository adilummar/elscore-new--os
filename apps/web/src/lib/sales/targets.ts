/**
 * A money target has an AED part and an INR part (owner decision 2026-12-30). Each is reached only by payments in its own
 * currency, and the two are never added together or converted.
 */
export interface TargetPart {
  currency: 'AED' | 'INR';
  target: number;
  actual: number;
  /** 1 means reached. */
  progress: number;
}

export function moneyParts(t: {
  targetValue: unknown;
  actual?: unknown;
  inr?: { target: number; actual: number } | null;
}): TargetPart[] {
  const part = (currency: TargetPart['currency'], target: number, actual: number): TargetPart => ({ currency, target, actual, progress: target > 0 ? actual / target : 0 });
  const parts: TargetPart[] = [];
  if (Number(t.targetValue) > 0) parts.push(part('AED', Number(t.targetValue), Number(t.actual ?? 0)));
  if (t.inr && t.inr.target > 0) parts.push(part('INR', t.inr.target, t.inr.actual));
  return parts;
}

export const targetMoney = (currency: string, value: number): string =>
  `${currency} ${value.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** What the form sends. An empty box means no target in that currency. */
export function moneyTarget(aed: string, inr: string): { ok: true; aed: number; inr: number } | { ok: false; error: string } {
  const [a, i] = [Number(aed || 0), Number(inr || 0)];
  if (!(a >= 0) || !(i >= 0)) return { ok: false, error: 'A target cannot be less than zero.' };
  if (a === 0 && i === 0) return { ok: false, error: 'Enter an AED target, an INR target, or both.' };
  return { ok: true, aed: a, inr: i };
}

export interface Money {
  aed: number;
  inr: number;
}

export interface TeamLimit {
  currency: 'AED' | 'INR';
  team: number;
  /** Already saved for people who are not in the form. */
  others: number;
  /** Never below zero. */
  left: number;
  over: boolean;
}

/**
 * People's targets together cannot be more than the team target. AED and INR are checked apart, and a currency with no
 * team target has no limit. The server checks the same rule.
 */
export function teamLimits(team: Money, given: Money[], others: Money[]): TeamLimit[] {
  const sum = (list: Money[], key: keyof Money) => list.reduce((total, m) => total + Math.round((m[key] || 0) * 100), 0) / 100;
  return ([['AED', 'aed'], ['INR', 'inr']] as const)
    .filter(([, key]) => team[key] > 0)
    .map(([currency, key]) => {
      const already = sum(others, key);
      const left = Math.round((team[key] - already - sum(given, key)) * 100) / 100;
      return { currency, team: team[key], others: already, left: Math.max(0, left), over: left < 0 };
    });
}

export function teamLimitError(limits: TeamLimit[]): string | null {
  const over = limits.find((l) => l.over);
  if (!over) return null;
  const rest = over.others > 0 ? ` Others already have ${targetMoney(over.currency, over.others)}.` : '';
  return `More than the team target of ${targetMoney(over.currency, over.team)}.${rest}`;
}
