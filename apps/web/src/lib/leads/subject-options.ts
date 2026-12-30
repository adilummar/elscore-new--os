/**
 * The subjects one box may offer: everything except what the student already has in another box. The box's own subject
 * stays, so a saved choice never disappears. The server refuses a repeat too.
 */
export function subjectOptions<T extends { id: string }>(subjects: T[], chosen: (string | null | undefined)[], own = ''): T[] {
  const taken = new Set(chosen.filter((id) => id && id !== own));
  return subjects.filter((s) => !taken.has(s.id));
}
