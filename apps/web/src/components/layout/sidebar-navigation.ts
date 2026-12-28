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
  CalendarDays,
  AlarmClock,
  UserX,
  FileText,
  ClipboardList,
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

  // 1. Employees (Phase 1 & 2). The link is for people who manage staff records or oversee the whole company. employee.read alone
  // does not earn it: Heads, Mentors and the Demo team hold it to look people up (owner decision 2026-12-28).
  if (
    isCeo ||
    hasPermission('employee.read-all') ||
    hasPermission('employee.update') ||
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

  // 7. Tutor HR (Recruitment Pipeline). tutor.payable.read alone does not earn it: Finance works from its own section
  // (owner decision 2026-12-28).
  if (
    isCeo ||
    ['tutor_lead.read', 'tutor_lead.manage', 'tutor_training.read', 'tutor_hr.tutors.read', 'tutor_coordination.read'].some(hasPermission)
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
  /** Pages that belong to this one, drawn indented under it. The parent is then lit only on its own page. */
  children?: NavLink[];
}

export type NavSectionKey = 'me' | 'sales' | 'demos' | 'mentoring' | 'people' | 'finance' | 'admin';

export interface NavSection {
  key: NavSectionKey;
  label: string;
  /** Drawn straight under Dashboard, with no heading and no way to close it. */
  headless?: boolean;
  items: NavLink[];
}

const FINANCE_LINK_PERMISSIONS = [
  'finance.dashboard.read', 'finance.account.read', 'finance.bill.read.all', 'finance.bill.read.sales', 'finance.bill.read.academics',
  'finance.bill.create.sales', 'finance.bill.create.academics', 'finance.submission.create', 'finance.receivable.read', 'finance.receivable.work',
  'finance.student-account.read', 'finance.student-account.read.own', 'finance.payroll.variable.approve', 'finance.expense.read', 'finance.expense.create', 'finance.expense.submit', 'finance.tutor-payment.read',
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
    items.push({
      name: 'My classes',
      href: '/tutor-portal',
      icon: BookOpen,
      children: [
        { name: 'My students', href: '/tutor-portal/students', icon: GraduationCap },
        { name: 'Class updates', href: '/tutor-portal/class-updates', icon: ClipboardList },
        { name: 'Exams', href: '/tutor-portal/exams', icon: FileText },
        { name: 'My earnings', href: '/tutor-portal/earnings', icon: Wallet },
      ],
    });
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
    // A tutor's page counts their own classes and exams, and links to the HR reviews that everyone else opens here.
    items.push({ name: 'My performance', href: isTutor(hasPermission, isCeo) ? '/tutor-portal/performance' : '/settings/performance', icon: Award });
  }
  return items;
}

/** A tutor or counsellor who sees only the demos given to them, and no sales work: their demos are personal, not a Sales section. */
function seesOnlyOwnDemos(hasPermission: (perm: string) => boolean): boolean {
  const ownDemos = hasPermission('demo.read_assigned') || hasPermission('demo.read_own');
  const salesWork = ['demo.read', 'demo.manage_all', 'lead.read', 'lead.read-all', 'target.read.own', 'target.read.team', 'followup.read', 'followup.read-all'].some(hasPermission);
  return ownDemos && !salesWork;
}

/** A tutor, whose own work is their whole menu. The CEO's broad grant does not make them one. */
function isTutor(hasPermission: (perm: string) => boolean, isCeo: boolean): boolean {
  return !isCeo && hasPermission('tutor.portal.read') && hasPermission('tutor.self.update');
}

function seesTeamPerformance(hasPermission: (perm: string) => boolean, isCeo: boolean): boolean {
  return isCeo || hasPermission('performance.read.team') || hasPermission('performance.read.all');
}

/** The Demos page tabs that also have their own sidebar link. On /demos with one of these, the plain Demos link is not lit. */
export const DEMO_QUEUE_LINK_VIEWS = ['today', 'overdue', 'pending'] as const;

/**
 * The Demos section of the Demo team: their demos, the daily queues as direct links to the matching Demos tab, and the families
 * whose details they keep up to date (the Leads page, scoped to their demos). A coordinator sees only the demos given to them.
 */
export function getDemoTeamNavItems(hasPermission: (perm: string) => boolean): NavLink[] {
  const items: NavLink[] = [];
  const companyWide = hasPermission('demo.read_all') || hasPermission('demo.manage_all');
  if (hasAny(hasPermission, ['demo.read', 'demo.read_all', 'demo.read_assigned', 'demo.manage_all'])) {
    items.push(
      { name: companyWide ? 'All demos' : 'My demos', href: '/demos', icon: Presentation },
      { name: 'Today', href: '/demos?view=today', icon: CalendarDays },
      { name: 'Overdue', href: '/demos?view=overdue', icon: AlarmClock },
      { name: 'No tutor', href: '/demos?view=pending', icon: UserX },
    );
  }
  if (hasAny(hasPermission, ['lead.read', 'lead.read-all'])) items.push({ name: 'Families', href: '/leads', icon: Contact });
  // The Demo Head's saved meeting links (owner decision 2026-12-11).
  if (hasPermission('demo.meeting_link.manage')) items.push({ name: 'Meeting links', href: '/demos/meeting-links', icon: Link2 });
  return items;
}

function hasAny(hasPermission: (perm: string) => boolean, perms: string[]): boolean {
  return perms.some(hasPermission);
}

/**
 * The whole sidebar below Dashboard, as sections in a fixed order: Me, Sales, Demos, Mentoring, People, Finance, Admin.
 * The Demos section is for the Demo team (Demo Head, Demo Admin, Demo Coordinator); everyone else finds Demos under Sales.
 * A tutor's own links sit straight under Dashboard, without the Me heading (owner decision 2026-12-27).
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
  // Whoever also reads every lead (CEO, Sales Head) keeps Leads and Demos under Sales and gets no Demos section.
  const demoTeam = hasPermission('lead.work.demo') && !hasPermission('lead.read-all');
  const salesLeadWork = hasPermission('lead.read') && !demoTeam;
  const seesDemos = any(['demo.read', 'demo.read_own', 'demo.read_assigned', 'demo.manage_all']) && !seesOnlyOwnDemos(hasPermission);
  if (any(['target.read.own', 'target.read.team']) || salesLeadWork) sales.push({ name: 'Sales overview', href: '/sales', icon: TrendingUp });
  if (any(['lead.read', 'lead.read-all']) && !demoTeam) sales.push({ name: 'Leads', href: '/leads', icon: Contact });
  if (any(['followup.read', 'followup.read-all'])) sales.push({ name: 'Follow-ups', href: '/follow-ups', icon: PhoneCall });
  if (seesDemos && !demoTeam) sales.push({ name: 'Demos', href: '/demos', icon: Presentation });
  // The Demo Head's saved meeting links (owner decision 2026-12-11).
  if (hasPermission('demo.meeting_link.manage') && !demoTeam) sales.push({ name: 'Meeting links', href: '/demos/meeting-links', icon: Link2 });
  if (roles.some((r) => MARKETING_ROLES.includes(r)) || hasPermission('analytics.ceo.read')) sales.push({ name: 'Marketing', href: '/marketing', icon: Megaphone });

  const demos: NavLink[] = demoTeam ? getDemoTeamNavItems(hasPermission) : [];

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
    { key: 'me', label: 'Me', headless: isTutor(hasPermission, isCeo), items: getPersonalNavItems(hasPermission, isCeo) },
    { key: 'sales', label: 'Sales', items: sales },
    { key: 'demos', label: 'Demos', items: demos },
    { key: 'mentoring', label: 'Mentoring', items: mentoring },
    { key: 'people', label: 'People', items: people },
    { key: 'finance', label: 'Finance', items: finance },
    { key: 'admin', label: 'Admin', items: admin },
  ];
  return sections.filter((s) => s.items.length > 0 || (s.key === 'mentoring' && seesMentoringWork(hasPermission)));
}

/**
 * Whether a sidebar link is the page being shown. An employee's own page also counts as the Employees link.
 * view is the page's ?view= value: a link to a Demos tab (/demos?view=today) is lit only on that tab.
 */
export function isLinkActive(href: string, pathname?: string | null, view?: string | null): boolean {
  if (!pathname) return false;
  const [path, query] = href.split('?');
  if (query !== undefined) return pathname === path && new URLSearchParams(query).get('view') === (view ?? null);
  if (href === '/demos' && pathname === '/demos' && (DEMO_QUEUE_LINK_VIEWS as readonly string[]).includes(view ?? '')) return false;
  if (href === '/settings/employees' && (pathname === '/employees' || pathname.startsWith('/employees/'))) return true;
  if (href === '/settings/performance') return pathname === href || pathname.startsWith(href + '/');
  // My students, Class updates, Exams and My earnings have their own links under My classes.
  if (href === '/tutor-portal') return pathname === href;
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
