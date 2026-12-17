/**
 * The Mentoring shell: which workspaces and supporting areas a person sees, which one is active, and the breadcrumb trail.
 * Pure rules over a permission list and a path. This only decides what to show; the API still decides what anyone may do.
 */
export interface NavItem { href: string; label: string; section: string; icon?: 'students' }

type Can = (permission: string) => boolean;

const sees = (can: Can) => can('mentoring.student.read-all') || can('mentoring.student.read-assigned');
/** Department-wide visibility: the Mentoring Head, the CEO and the Co-founder. */
const wide = (can: Can) => can('mentoring.student.read-all');

/** Phase 1 onboarding is the students whose activation is in progress. */
export const ONBOARDING_HREF = '/mentoring/students?status=ACTIVATION_IN_PROGRESS';

/** The workspaces. Students comes first: it is where a Mentor finds a student and sees their whole journey. The rest stay large. */
export function primaryNav(can: Can): NavItem[] {
  if (!sees(can)) return [];
  return [
    { href: '/mentoring/students', label: wide(can) ? 'Students' : 'My Students', section: 'students', icon: 'students' },
    { href: '/mentoring/classes', label: 'Classes', section: 'classes' },
    { href: '/mentoring/exams', label: 'Exams', section: 'exams' },
    { href: '/mentoring/meetings', label: 'Meetings', section: 'meetings' },
    { href: '/mentoring/complaints', label: 'Complaints', section: 'complaints' },
    { href: '/mentoring/payments', label: 'Payments', section: 'payments' },
  ];
}

/**
 * Supporting areas, each reachable in one place only. There is no Final approvals link: a student is activated when the last stage is
 * verified, so nothing waits on that page any more.
 */
export function secondaryNav(can: Can): NavItem[] {
  const out: NavItem[] = [];
  if (can('mentoring.task.work') || can('mentoring.task.create')) out.push({ href: '/mentoring/tasks', label: 'Tasks', section: 'tasks' });
  // Onboarding is a Students filter. The Head follows every onboarding; a Mentor sees their own on the dashboard and in My Students.
  if (wide(can)) out.push({ href: ONBOARDING_HREF, label: 'Phase 1 onboarding', section: 'onboarding' });
  if (can('mentoring.allocation.read') || can('mentoring.staff.read')) out.push({ href: '/mentoring/allocation', label: 'Allocation', section: 'allocation' });
  if (can('mentoring.staff.read')) out.push({ href: '/mentoring/staff', label: wide(can) ? 'Staff and capacity' : 'Mentors and counselors', section: 'staff' });
  // The same page shows the whole department to the Head and a Mentor's own hours and students to a Mentor.
  if (sees(can)) out.push({ href: '/mentoring/overview', label: wide(can) ? 'Department overview' : 'Hours and workload', section: 'overview' });
  return out;
}

export interface NavGroup { label: string; items: NavItem[] }

/**
 * The sidebar, in groups. Daily work is what a person opens every day: the student list, the four work lists and their tasks. The second
 * group is for planning: the Head's department pages, or a Mentor's own hours. Empty groups are left out.
 */
export function navGroups(can: Can): NavGroup[] {
  const secondary = secondaryNav(can);
  const daily = [...primaryNav(can), ...secondary.filter((n) => n.section === 'tasks')];
  const rest = secondary.filter((n) => n.section !== 'tasks');
  return [
    { label: 'Daily work', items: daily },
    { label: wide(can) ? 'Department' : 'Planning', items: rest },
  ].filter((g) => g.items.length > 0);
}

/** The first place a person should land, or null when Mentoring has nothing for them. */
export function landingPath(can: Can): string | null {
  // A Mentor still lands on the day's classes; Students is one click away.
  const first = primaryNav(can).find((n) => n.section !== 'students') ?? secondaryNav(can)[0];
  return first ? first.href.split('?')[0] : null;
}

/** The section a path belongs to: the segment after /mentoring. The bare /mentoring counts as Classes, its landing place. */
export function sectionOf(pathname: string): string {
  const seg = pathname.replace(/\/+$/, '').split('/')[2] ?? '';
  return seg || 'classes';
}

/**
 * Which nav item is current. Two items can share a page (My students and Phase 1 onboarding are both the student list, Complaints and the
 * overview are both the dashboard), so those are told apart by the one query value that differs.
 */
export function isCurrent(item: NavItem, pathname: string, query: { status?: string | null; card?: string | null } = {}): boolean {
  const section = sectionOf(pathname);
  if (item.section === 'onboarding') return section === 'students' && query.status === 'ACTIVATION_IN_PROGRESS';
  if (item.section === 'students') return section === 'students' && query.status !== 'ACTIVATION_IN_PROGRESS';
  if (item.section === 'complaints') return section === 'complaints' || (section === 'dashboard' && !!query.card?.startsWith('complaints_'));
  return item.section === section;
}

/** What to tell someone who can look at Mentoring records but cannot change them (the Head, the CEO, the Co-founder). Null for those who can work. */
export function readOnlyNotice(can: Can): string | null {
  if (!sees(can) || can('mentoring.stage.work')) return null;
  return 'You can view Mentoring records here. Changes and verification are made by the assigned Mentor.';
}

const titleOf = (section: string, can?: Can): string => {
  const base: Record<string, string> = {
    classes: 'Classes', exams: 'Exams', meetings: 'Meetings', complaints: 'Complaints', payments: 'Payments', students: can && wide(can) ? 'Students' : 'My Students', tasks: 'Tasks', allocation: 'Allocation',
    approvals: 'Final approvals', staff: 'Mentors and counselors', dashboard: 'Work lists', overview: can && wide(can) ? 'Department overview' : 'Hours and workload',
  };
  return base[section] ?? 'Mentoring';
};

export interface Crumb { label: string; href?: string }

/** Mentoring / Section / (what is open). The last crumb is the current page and has no link. */
export function breadcrumbsOf(pathname: string, detail?: string, can?: Can): Crumb[] {
  const section = sectionOf(pathname);
  const depth = pathname.replace(/\/+$/, '').split('/').length - 2;
  const title = titleOf(section, can);
  const crumbs: Crumb[] = [{ label: 'Mentoring', href: '/mentoring' }];
  if (depth <= 1) return [...crumbs, { label: title }];
  crumbs.push({ label: title, href: `/mentoring/${section}` });
  crumbs.push({ label: detail || 'Details' });
  return crumbs;
}
