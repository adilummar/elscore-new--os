/**
 * Which home a person lands on at /dashboard, from the permissions and roles of the role they are working in. Sales work wins
 * over the specialist homes: someone who also handles leads keeps the sales dashboard, as before.
 */
export type HomeKind = 'ceo' | 'mentor' | 'mentoring-head' | 'hr' | 'tutor' | 'demo' | 'finance' | 'sales';

/** Demo staff who run demos for the company or a team, as opposed to a tutor who only sees the demos given to them. */
const DEMO_OPERATIONS = ['demo.read_all', 'demo.manage_operations', 'demo.coordinate'];

export function homeFor(perms: readonly string[], roles: readonly string[]): HomeKind {
  const has = (p: string) => perms.includes(p);
  if (has('analytics.ceo.read')) return 'ceo';

  // The Demo team reads the leads of the families it works on (lead.work.demo); that alone is not Sales work.
  const isSales = (has('lead.read') && !has('lead.work.demo')) || has('followup.read');
  if (isSales) return 'sales';

  const isMentoringHead = roles.includes('MENTORING_HEAD') || has('mentoring.student.read-all');
  const isMentor = roles.includes('MENTOR') || (has('mentoring.student.read-assigned') && !isMentoringHead);
  if (isMentor) return 'mentor';
  if (isMentoringHead) return 'mentoring-head';
  if (has('tutor_lead.manage') || has('tutor_lead.read')) return 'hr';
  if (has('tutor.portal.read')) return 'tutor';
  if (has('demo.read') && DEMO_OPERATIONS.some(has)) return 'demo';
  if (has('finance.dashboard.read')) return 'finance';
  return 'sales';
}
