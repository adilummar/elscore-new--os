import {
  Briefcase,
  Users,
  UserPlus,
  UserCheck,
  Banknote,
  School,
  TrendingUp,
  Contact,
  PhoneCall,
  Presentation,
  Link2,
  Megaphone,
  UsersRound,
  Wallet,
  FileBarChart,
  Settings,
  Award,
  GraduationCap,
  BookOpen,
  CalendarClock,
  Clock,
  ClipboardEdit,
  Calendar,
  type LucideIcon,
} from 'lucide-react';

export interface HrSubItem {
  name: string;
  href: string;
  icon: LucideIcon;
  permission: string;
}

/**
 * Derives accessible sub-items for the expandable HR Management sidebar group
 * based on the authenticated user's permissions.
 */
export function getHrSubItems(
  hasPermission: (perm: string) => boolean,
  isCeo: boolean = false
): HrSubItem[] {
  const items: HrSubItem[] = [];

  // 1. Employees (Phase 1 & 2)
  if (
    isCeo ||
    hasPermission('employee.read-all') ||
    hasPermission('employee.read') ||
    hasPermission('analytics.ceo.read')
  ) {
    items.push({
      name: 'Employees',
      href: '/settings/employees',
      icon: Briefcase,
      permission: 'employee.read-all',
    });
  }

  // 2. Workforce & Vacancies (Phase 4)
  if (isCeo || hasPermission('vacancy.read')) {
    items.push({
      name: 'Workforce & Vacancies',
      href: '/settings/vacancies',
      icon: Users,
      permission: 'vacancy.read',
    });
  }

  // 3. Candidates & Offers (Phase 5)
  if (isCeo || hasPermission('candidate.read') || hasPermission('offer.read')) {
    items.push({
      name: 'Candidates & Offers',
      href: '/settings/candidates',
      icon: UserPlus,
      permission: 'candidate.read',
    });
  }

  // 4. Onboarding & Probation (Phase 6)
  if (isCeo || hasPermission('onboarding.read') || hasPermission('probation.read')) {
    items.push({
      name: 'Onboarding & Probation',
      href: '/settings/onboarding',
      icon: UserCheck,
      permission: 'onboarding.read',
    });
  }

  // 5. Payroll & Payables (Phase 3)
  if (isCeo || hasPermission('payroll.run.read') || hasPermission('tutor.payable.read')) {
    items.push({
      name: 'Payroll & Payables',
      href: '/settings/payroll',
      icon: Banknote,
      permission: 'payroll.run.read',
    });
  }

  // 6. Performance Management (Phase 7)
  if (
    isCeo ||
    hasPermission('performance.read.own') ||
    hasPermission('performance.read.team') ||
    hasPermission('performance.read.all')
  ) {
    items.push({
      name: 'Performance',
      href: '/settings/performance',
      icon: Award,
      permission: 'performance.read.own',
    });
  }

  // 7. Tutor HR (Recruitment Pipeline)
  if (
    isCeo ||
    ['tutor_lead.read', 'tutor_lead.manage', 'tutor_training.read', 'tutor_hr.tutors.read', 'tutor_coordination.read', 'tutor.payable.read'].some(hasPermission)
  ) {
    items.push({
      name: 'Tutor HR',
      href: '/tutor-hr',
      icon: School,
      permission: 'tutor_lead.read',
    });
  }

  return items;
}

export interface NavLink {
  name: string;
  href: string;
  icon: LucideIcon;
}

export type NavSectionKey = 'me' | 'sales' | 'mentoring' | 'people' | 'finance' | 'admin';

export interface NavSection {
  key: NavSectionKey;
  label: string;
  items: NavLink[];
}

const FINANCE_LINK_PERMISSIONS = [
  'finance.dashboard.read', 'finance.account.read', 'finance.bill.read.all', 'finance.bill.read.sales', 'finance.bill.read.academics',
  'finance.bill.create.sales', 'finance.bill.create.academics', 'finance.submission.create', 'finance.receivable.read', 'finance.receivable.work',
  'finance.student-account.read', 'finance.expense.read', 'finance.expense.create', 'finance.expense.submit', 'finance.tutor-payment.read',
  'finance.tutor-payment.prepare', 'finance.payroll.read', 'finance.advance.read', 'finance.report.read', 'finance.refund.read',
];

const MARKETING_ROLES = ['MARKETING_HEAD', 'PERFORMANCE_MARKETER', 'CEO', 'CO_FOUNDER'];

/** Whether the person runs Mentoring classes, and so gets the full Mentoring group rather than a single link. */
export function seesMentoringWork(hasPermission: (perm: string) => boolean): boolean {
  return hasPermission('mentoring.student.read-all') || hasPermission('mentoring.student.read-assigned');
}

/**
 * The everyday links a person uses for their own work: their classes, their hours, their attendance, leave and performance.
 * Each link shows only when the page behind it would open for this user, so nobody is sent to a permission error.
 * Someone who also reviews a team's performance finds Performance under People instead, as both open the same page.
 */
export function getPersonalNavItems(hasPermission: (perm: string) => boolean, isCeo: boolean = false): NavLink[] {
  const items: NavLink[] = [];
  if (hasPermission('tutor.portal.read')) {
    items.push({ name: 'My classes', href: '/tutor-portal', icon: BookOpen });
  }
  // Working hours belong to a tutor profile; the API refuses anyone else, so the CEO's broad grant does not count.
  if (hasPermission('tutor.portal.read') && hasPermission('tutor.self.update')) {
    items.push({ name: 'My availability', href: '/tutor-availability', icon: CalendarClock });
  }
  if (seesOnlyOwnDemos(hasPermission)) {
    items.push({ name: 'My demos', href: '/demos', icon: Presentation });
  }
  // The Attendance page shows a person's own record, and the team view to those who may see it.
  if (['attendance.read.own', 'attendance.action.own', 'attendance.read.team', 'employee.read-all', 'analytics.ceo.read'].some(hasPermission)) {
    items.push({ name: 'Attendance', href: '/attendance', icon: Clock });
  }
  if (hasPermission('leave.request.own') || hasPermission('leave.read.all')) {
    items.push({ name: 'Leaves', href: '/leaves', icon: Calendar });
  }
  if (hasPermission('performance.read.own') && !seesTeamPerformance(hasPermission, isCeo)) {
    items.push({ name: 'My performance', href: '/settings/performance', icon: Award });
  }
  return items;
}

/** A tutor or counsellor who sees only the demos given to them, and no sales work: their demos are personal, not a Sales section. */
function seesOnlyOwnDemos(hasPermission: (perm: string) => boolean): boolean {
  const ownDemos = hasPermission('demo.read_assigned') || hasPermission('demo.read_own');
  const salesWork = ['demo.read', 'demo.manage_all', 'lead.read', 'lead.read-all', 'target.read.own', 'target.read.team', 'followup.read', 'followup.read-all'].some(hasPermission);
  return ownDemos && !salesWork;
}

function seesTeamPerformance(hasPermission: (perm: string) => boolean, isCeo: boolean): boolean {
  return isCeo || hasPermission('performance.read.team') || hasPermission('performance.read.all');
}

/**
 * The whole sidebar below Dashboard, as sections in a fixed order: Me, Sales, Mentoring, People, Finance, Admin.
 * A section with nothing the person may open is left out. Every rule is a permission, except Marketing, which has no permission
 * of its own yet and still goes by role. The Mentoring section of someone who runs classes is drawn by MentoringNav, so here it is empty.
 */
export function getNavSections(
  hasPermission: (perm: string) => boolean,
  options: { isCeo?: boolean; roles?: readonly string[] } = {},
): NavSection[] {
  const isCeo = Boolean(options.isCeo);
  const roles = options.roles ?? [];
  const hr = getHrSubItems(hasPermission, isCeo);
  const hrItem = (href: string) => hr.find((i) => i.href === href);
  const any = (perms: string[]) => perms.some(hasPermission);

  const sales: NavLink[] = [];
  // The Demo team reads leads only for the families it works on (lead.work.demo); the Sales overview is not for them.
  const salesLeadWork = hasPermission('lead.read') && !hasPermission('lead.work.demo');
  if (any(['target.read.own', 'target.read.team']) || salesLeadWork) sales.push({ name: 'Sales overview', href: '/sales', icon: TrendingUp });
  if (any(['lead.read', 'lead.read-all'])) sales.push({ name: 'Leads', href: '/leads', icon: Contact });
  if (any(['followup.read', 'followup.read-all'])) sales.push({ name: 'Follow-ups', href: '/follow-ups', icon: PhoneCall });
  if (any(['demo.read', 'demo.read_own', 'demo.read_assigned', 'demo.manage_all']) && !seesOnlyOwnDemos(hasPermission)) sales.push({ name: 'Demos', href: '/demos', icon: Presentation });
  // The Demo Head's saved meeting links (owner decision 2026-12-11).
  if (hasPermission('demo.meeting_link.manage')) sales.push({ name: 'Meeting links', href: '/demos/meeting-links', icon: Link2 });
  if (roles.some((r) => MARKETING_ROLES.includes(r)) || hasPermission('analytics.ceo.read')) sales.push({ name: 'Marketing', href: '/marketing', icon: Megaphone });

  const mentoring: NavLink[] = [];
  if (!seesMentoringWork(hasPermission) && hasPermission('mentoring.task.work')) mentoring.push({ name: 'Mentoring tasks', href: '/mentoring', icon: GraduationCap });

  const people: NavLink[] = [];
  if (any(['attendance.read.team', 'employee.read-all'])) people.push({ name: 'Staffs', href: '/staffs', icon: UsersRound });
  if (hasPermission('attendance.correct') && hasPermission('attendance.read.team')) people.push({ name: 'Attendance corrections', href: '/attendance/management', icon: ClipboardEdit });
  for (const href of ['/settings/employees', '/settings/vacancies', '/settings/candidates', '/settings/onboarding', '/tutor-hr']) {
    const item = hrItem(href);
    if (item) people.push({ name: item.name, href: item.href, icon: item.icon });
  }
  if (seesTeamPerformance(hasPermission, isCeo)) people.push({ name: 'Performance', href: '/settings/performance', icon: Award });

  const finance: NavLink[] = [];
  if (any(FINANCE_LINK_PERMISSIONS)) finance.push({ name: 'Finance', href: '/finance', icon: Wallet });
  const payroll = hrItem('/settings/payroll');
  if (payroll) finance.push({ name: payroll.name, href: payroll.href, icon: payroll.icon });

  const admin: NavLink[] = [];
  if (any(['report.view', 'analytics.ceo.read', 'target.read.team'])) admin.push({ name: 'Reports', href: '/reports', icon: FileBarChart });
  if (any(['role.manage', 'settings.read', 'audit.view', 'user.read', 'employee.read-all', 'reference.manage', 'mentoring.template.manage'])) {
    admin.push({ name: 'Settings', href: '/settings', icon: Settings });
  }

  const sections: NavSection[] = [
    { key: 'me', label: 'Me', items: getPersonalNavItems(hasPermission, isCeo) },
    { key: 'sales', label: 'Sales', items: sales },
    { key: 'mentoring', label: 'Mentoring', items: mentoring },
    { key: 'people', label: 'People', items: people },
    { key: 'finance', label: 'Finance', items: finance },
    { key: 'admin', label: 'Admin', items: admin },
  ];
  return sections.filter((s) => s.items.length > 0 || (s.key === 'mentoring' && seesMentoringWork(hasPermission)));
}

/** Whether a sidebar link is the page being shown. An employee's own page also counts as the Employees link. */
export function isLinkActive(href: string, pathname?: string | null): boolean {
  if (!pathname) return false;
  if (href === '/settings/employees' && (pathname === '/employees' || pathname.startsWith('/employees/'))) return true;
  if (href === '/settings/performance') return pathname === href || pathname.startsWith(href + '/');
  return isNavItemActive(href, pathname);
}

/** Sections the CEO and other people with long menus start with closed: all but the one holding the current page. */
export const LONG_MENU_LINKS = 14;
export function defaultCollapsedSections(sections: readonly NavSection[], pathname?: string | null): NavSectionKey[] {
  const total = sections.reduce((n, s) => n + s.items.length, 0);
  if (total < LONG_MENU_LINKS) return [];
  return sections
    .filter((s) => s.key !== 'me' && !s.items.some((i) => isLinkActive(i.href, pathname)) && !(s.key === 'mentoring' && pathname?.startsWith('/mentoring')))
    .map((s) => s.key);
}

export const HR_ROUTES = [
  '/settings/employees',
  '/employees',
  '/settings/vacancies',
  '/settings/candidates',
  '/settings/onboarding',
  '/settings/payroll',
  '/settings/performance',
  '/tutor-hr',
];

/**
 * Checks whether the current pathname matches an HR Management sub-route.
 */
export function isHrRouteActive(pathname?: string | null): boolean {
  if (!pathname) return false;
  return HR_ROUTES.some((route) => pathname.startsWith(route));
}

/**
 * Checks whether a top-level sidebar navigation item should be marked active.
 * For `/settings`, returns true only for the root settings hub or non-HR settings subpages
 * (e.g. `/settings/users`, `/settings/roles`), preventing collision with HR Management routes.
 */
export function isNavItemActive(itemHref: string, pathname?: string | null): boolean {
  if (!pathname) return false;
  if (itemHref === '/settings') {
    return pathname === '/settings' || (pathname.startsWith('/settings/') && !isHrRouteActive(pathname));
  }
  // Attendance corrections has its own link, so it does not also light up Attendance.
  if (itemHref === '/attendance' && (pathname === '/attendance/management' || pathname.startsWith('/attendance/management/'))) {
    return false;
  }
  // Meeting links has its own link, so it does not also light up Demos.
  if (itemHref === '/demos' && (pathname === '/demos/meeting-links' || pathname.startsWith('/demos/meeting-links/'))) {
    return false;
  }
  return pathname === itemHref || pathname.startsWith(itemHref + '/');
}
