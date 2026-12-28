import { defaultCollapsedSections, getHrSubItems, getNavSections, getPersonalNavItems, isHrRouteActive, isLinkActive, isNavItemActive, HR_ROUTES } from './sidebar-navigation';
import { STAGING_ROLE_PERMISSIONS } from './sidebar-roles.fixture';

describe('sidebar-navigation', () => {
  describe('getHrSubItems', () => {
    it('returns all 7 sub-items when user has full HR permissions', () => {
      const hrPermissions = new Set([
        'employee.read-all',
        'vacancy.read',
        'candidate.read',
        'onboarding.read',
        'payroll.run.read',
        'performance.read.own',
        'tutor_lead.read',
      ]);
      const hasPermission = (p: string) => hrPermissions.has(p);

      const items = getHrSubItems(hasPermission, false);
      expect(items).toHaveLength(7);
      expect(items.map((i) => i.name)).toEqual([
        'Employees',
        'Workforce & Vacancies',
        'Candidates & Offers',
        'Onboarding & Probation',
        'Payroll & Payables',
        'Performance',
        'Tutor HR',
      ]);
      expect(items.map((i) => i.href)).toEqual([
        '/settings/employees',
        '/settings/vacancies',
        '/settings/candidates',
        '/settings/onboarding',
        '/settings/payroll',
        '/settings/performance',
        '/tutor-hr',
      ]);
    });

    it('returns all 7 sub-items for CEO regardless of explicit permissions', () => {
      const hasPermission = () => false;
      const items = getHrSubItems(hasPermission, true);
      expect(items).toHaveLength(7);
      expect(items.map((i) => i.name)).toEqual([
        'Employees',
        'Workforce & Vacancies',
        'Candidates & Offers',
        'Onboarding & Probation',
        'Payroll & Payables',
        'Performance',
        'Tutor HR',
      ]);
    });

    it('returns empty array when user has no HR permissions', () => {
      const nonHrPermissions = new Set(['lead.read', 'lead.create', 'demo.read']);
      const hasPermission = (p: string) => nonHrPermissions.has(p);

      const items = getHrSubItems(hasPermission, false);
      expect(items).toEqual([]);
    });

    it('handles selective/granular permission grants correctly', () => {
      // Only Vacancies
      const vacancyUser = (p: string) => p === 'vacancy.read';
      const vacancyItems = getHrSubItems(vacancyUser, false);
      expect(vacancyItems).toHaveLength(1);
      expect(vacancyItems[0].name).toBe('Workforce & Vacancies');
      expect(vacancyItems[0].href).toBe('/settings/vacancies');

      // Only Candidates & Offers
      const candidateUser = (p: string) => p === 'candidate.read';
      const candidateItems = getHrSubItems(candidateUser, false);
      expect(candidateItems).toHaveLength(1);
      expect(candidateItems[0].name).toBe('Candidates & Offers');

      // Only Onboarding
      const onboardingUser = (p: string) => p === 'onboarding.read';
      const onboardingItems = getHrSubItems(onboardingUser, false);
      expect(onboardingItems).toHaveLength(1);
      expect(onboardingItems[0].name).toBe('Onboarding & Probation');

      // Only Payroll
      const payrollUser = (p: string) => p === 'payroll.run.read';
      const payrollItems = getHrSubItems(payrollUser, false);
      expect(payrollItems).toHaveLength(1);
      expect(payrollItems[0].name).toBe('Payroll & Payables');

      // Only Performance (team scope)
      const performanceUser = (p: string) => p === 'performance.read.team';
      const performanceItems = getHrSubItems(performanceUser, false);
      expect(performanceItems).toHaveLength(1);
      expect(performanceItems[0].name).toBe('Performance');

      // Only Tutor HR (manage scope)
      const tutorUser = (p: string) => p === 'tutor_lead.manage';
      const tutorItems = getHrSubItems(tutorUser, false);
      expect(tutorItems).toHaveLength(1);
      expect(tutorItems[0].name).toBe('Tutor HR');
    });

    it('shows Employees to those who manage or oversee all staff, not to everyone who can look a person up', () => {
      const names = (perm: string) => getHrSubItems((p) => p === perm, false).map((i) => i.name);
      expect(names('employee.update')).toEqual(['Employees']);
      expect(names('employee.read-all')).toEqual(['Employees']);
      expect(names('employee.read')).toEqual([]);
    });

    it('gives tutor payables alone the Payroll & Payables link, not Tutor HR', () => {
      expect(getHrSubItems((p) => p === 'tutor.payable.read', false).map((i) => i.name)).toEqual(['Payroll & Payables']);
    });
  });

  describe('isHrRouteActive', () => {
    it('returns true for exact HR module routes', () => {
      for (const route of HR_ROUTES) {
        expect(isHrRouteActive(route)).toBe(true);
      }
    });

    it('returns true for nested child routes of HR modules', () => {
      expect(isHrRouteActive('/settings/employees/EMP-001')).toBe(true);
      expect(isHrRouteActive('/settings/vacancies/new')).toBe(true);
      expect(isHrRouteActive('/settings/candidates/123/interview')).toBe(true);
      expect(isHrRouteActive('/settings/onboarding/tasks')).toBe(true);
      expect(isHrRouteActive('/settings/payroll/run/preview')).toBe(true);
      expect(isHrRouteActive('/settings/performance/cycles/2026-Q1')).toBe(true);
      expect(isHrRouteActive('/tutor-hr/pipeline/tutor-123')).toBe(true);
      expect(isHrRouteActive('/employees/overview')).toBe(true);
    });

    it('returns false for unrelated settings and application routes', () => {
      expect(isHrRouteActive('/dashboard')).toBe(false);
      expect(isHrRouteActive('/sales')).toBe(false);
      expect(isHrRouteActive('/leads')).toBe(false);
      expect(isHrRouteActive('/leads/123')).toBe(false);
      expect(isHrRouteActive('/attendance')).toBe(false);
      expect(isHrRouteActive('/leaves')).toBe(false);
      expect(isHrRouteActive('/settings')).toBe(false);
      expect(isHrRouteActive('/settings/pricing')).toBe(false);
      expect(isHrRouteActive('/settings/roles')).toBe(false);
    });

    it('returns false for null, undefined, and empty string', () => {
      expect(isHrRouteActive(null)).toBe(false);
      expect(isHrRouteActive(undefined)).toBe(false);
      expect(isHrRouteActive('')).toBe(false);
    });
  });

  describe('isNavItemActive', () => {
    it('returns true for Settings link on root settings hub and non-HR settings subpages', () => {
      expect(isNavItemActive('/settings', '/settings')).toBe(true);
      expect(isNavItemActive('/settings', '/settings/users')).toBe(true);
      expect(isNavItemActive('/settings', '/settings/roles')).toBe(true);
      expect(isNavItemActive('/settings', '/settings/permissions')).toBe(true);
      expect(isNavItemActive('/settings', '/settings/delegations')).toBe(true);
      expect(isNavItemActive('/settings', '/settings/pricing')).toBe(true);
      expect(isNavItemActive('/settings', '/settings/reference-data')).toBe(true);
      expect(isNavItemActive('/settings', '/settings/attendance')).toBe(true);
      expect(isNavItemActive('/settings', '/settings/audit')).toBe(true);
    });

    it('regression: does not highlight Settings link when on HR module routes', () => {
      expect(isNavItemActive('/settings', '/settings/vacancies')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/payroll')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/performance')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/employees')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/candidates')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/onboarding')).toBe(false);
      expect(isNavItemActive('/settings', '/employees')).toBe(false);
      expect(isNavItemActive('/settings', '/tutor-hr')).toBe(false);
    });

    it('regression: does not highlight Settings link on nested child routes of HR modules', () => {
      expect(isNavItemActive('/settings', '/settings/vacancies/new')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/payroll/run/123')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/performance/cycles/2026-Q1')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/employees/EMP-001')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/candidates/CAN-999/interview')).toBe(false);
      expect(isNavItemActive('/settings', '/settings/onboarding/tasks/TASK-1')).toBe(false);
    });

    it('correctly identifies active states for standard non-settings nav items', () => {
      expect(isNavItemActive('/dashboard', '/dashboard')).toBe(true);
      expect(isNavItemActive('/dashboard', '/attendance')).toBe(false);
      expect(isNavItemActive('/attendance', '/attendance')).toBe(true);
      expect(isNavItemActive('/leaves', '/leaves')).toBe(true);
      expect(isNavItemActive('/staffs', '/staffs')).toBe(true);
      expect(isNavItemActive('/sales', '/sales')).toBe(true);
      expect(isNavItemActive('/sales', '/sales/pipeline')).toBe(true);
      expect(isNavItemActive('/leads', '/leads')).toBe(true);
      expect(isNavItemActive('/leads', '/leads/123')).toBe(true);
    });

    it('returns false for null, undefined, or empty pathname', () => {
      expect(isNavItemActive('/settings', null)).toBe(false);
      expect(isNavItemActive('/settings', undefined)).toBe(false);
      expect(isNavItemActive('/settings', '')).toBe(false);
    });

    it('lights Attendance corrections, not Attendance, on the corrections page', () => {
      expect(isNavItemActive('/attendance', '/attendance/management')).toBe(false);
      expect(isNavItemActive('/attendance/management', '/attendance/management')).toBe(true);
      expect(isNavItemActive('/attendance', '/attendance')).toBe(true);
    });
  });

  describe('getPersonalNavItems', () => {
    const itemsFor = (perms: string[]) => getPersonalNavItems((p) => perms.includes(p)).map((i) => i.name);

    it('hides Attendance from a Mentor, who has no own-attendance permission', () => {
      expect(itemsFor(['attendance.tutor.read', 'attendance.tutor.verify', 'mentoring.student.read-assigned'])).toEqual([]);
    });

    it('shows Attendance and Leaves to staff who mark their own attendance', () => {
      expect(itemsFor(['attendance.action.own', 'attendance.read.own', 'leave.request.own'])).toEqual(['Attendance', 'Leaves']);
    });

    it('shows My performance only to someone who does not also review a team', () => {
      expect(itemsFor(['performance.read.own'])).toEqual(['My performance']);
      expect(itemsFor(['performance.read.own', 'performance.read.team'])).toEqual([]);
    });
  });

  describe('getNavSections for the roles on staging', () => {
    const menuOf = (role: string, pathname = '/dashboard') => {
      const perms = STAGING_ROLE_PERMISSIONS[role];
      const sections = getNavSections((p) => perms.includes(p), { isCeo: role === 'CEO', roles: [role] });
      return {
        menu: Object.fromEntries(sections.map((s) => [s.label, s.items.map((i) => i.name)])),
        collapsed: defaultCollapsedSections(sections, pathname),
      };
    };

    it('gives a tutor only their own work, with no broken Attendance link and no Sales heading', () => {
      expect(menuOf('TUTOR').menu).toEqual({ Me: ['My classes', 'My availability', 'My demos', 'My performance'] });
    });

    it('opens the tutor\'s own numbers from My performance, and the HR reviews for everyone else', () => {
      const href = (role: string) => getPersonalNavItems((p) => STAGING_ROLE_PERMISSIONS[role].includes(p)).find((i) => i.name === 'My performance')?.href;
      expect(href('TUTOR')).toBe('/tutor-portal/performance');
      expect(href('SALES_COUNSELLOR')).toBe('/settings/performance');
    });

    it('puts a tutor\'s links straight under Dashboard, with no Me heading; everyone else keeps it', () => {
      const me = (role: string) => getNavSections((p) => STAGING_ROLE_PERMISSIONS[role].includes(p), { isCeo: role === 'CEO', roles: [role] }).find((s) => s.key === 'me');
      expect(me('TUTOR')?.headless).toBe(true);
      expect(me('SALES_COUNSELLOR')?.headless).toBe(false);
      expect(me('CEO')?.headless).toBe(false);
    });

    it('keeps My students, Class updates, Exams and My earnings under My classes, each lit only on its own page', () => {
      const classes = getPersonalNavItems((p) => STAGING_ROLE_PERMISSIONS.TUTOR.includes(p))[0];
      const links = [classes, ...(classes.children ?? [])];
      expect(links.map((l) => l.name)).toEqual(['My classes', 'My students', 'Class updates', 'Exams', 'My earnings']);
      for (const at of links) expect(links.filter((l) => isLinkActive(l.href, at.href))).toEqual([at]);
    });

    it('groups a sales counsellor\'s work under Sales and their own items under Me', () => {
      expect(menuOf('SALES_COUNSELLOR').menu).toEqual({
        Me: ['Attendance', 'Leaves', 'My performance'],
        Sales: ['Sales overview', 'Leads', 'Follow-ups', 'Demos'],
        Finance: ['Finance'],
      });
    });

    it('gives a Mentor the Mentoring group without an Attendance link', () => {
      const { menu } = menuOf('MENTOR');
      expect(Object.keys(menu)).toEqual(['Me', 'Mentoring', 'Finance']);
      expect(menu.Me).toEqual(['My performance']);
    });

    it('gives the Finance Head the Finance section with payroll', () => {
      expect(menuOf('FINANCE_HEAD').menu.Finance).toEqual(['Finance', 'Payroll & Payables']);
    });

    it.each([
      ['SALES_HEAD', ['Staffs', 'Performance']],
      ['FINANCE_HEAD', ['Performance']],
      ['DEMO_HEAD', ['Performance']],
      ['MENTOR', undefined],
      ['MENTORING_HEAD', undefined],
      ['DEMO_ADMIN', undefined],
      ['DEMO_COORDINATOR', undefined],
    ])('leaves the company-wide Employees and Tutor HR links out of the %s menu', (role, people) => {
      expect(menuOf(role).menu.People).toEqual(people);
    });

    it('keeps HR work under People for an HR Manager', () => {
      expect(menuOf('HR_MANAGER').menu.People).toEqual([
        'Staffs', 'Attendance corrections', 'Employees', 'Workforce & Vacancies', 'Candidates & Offers', 'Onboarding & Probation', 'Tutor HR', 'Performance',
      ]);
    });

    it('gives the Demo team a Demos section of their own, with no Sales heading', () => {
      expect(menuOf('DEMO_HEAD').menu).toEqual({
        Me: ['Attendance', 'Leaves'],
        Demos: ['All demos', 'Today', 'Overdue', 'No tutor', 'Families', 'Meeting links'],
        People: ['Performance'],
      });
      expect(menuOf('DEMO_ADMIN').menu).toEqual({
        Me: ['Attendance', 'Leaves', 'My performance'],
        Demos: ['All demos', 'Today', 'Overdue', 'No tutor', 'Families'],
      });
    });

    it('calls a coordinator\'s list My demos, as they see only the demos given to them', () => {
      expect(menuOf('DEMO_COORDINATOR').menu.Demos).toEqual(['My demos', 'Today', 'Overdue', 'No tutor', 'Families']);
    });

    it('keeps Leads and Demos under Sales for Sales and the CEO', () => {
      expect(menuOf('SALES_HEAD').menu.Demos).toBeUndefined();
      expect(menuOf('CEO').menu.Sales).toEqual(expect.arrayContaining(['Leads', 'Demos']));
      expect(menuOf('CEO').menu.Demos).toBeUndefined();
    });

    it('lights a Demos queue link only on its own tab, and All demos on the others', () => {
      expect(isLinkActive('/demos?view=today', '/demos', 'today')).toBe(true);
      expect(isLinkActive('/demos?view=today', '/demos', 'overdue')).toBe(false);
      expect(isLinkActive('/demos?view=today', '/demos', null)).toBe(false);
      expect(isLinkActive('/demos?view=today', '/demos/abc', 'today')).toBe(false);
      expect(isLinkActive('/demos', '/demos', 'today')).toBe(false);
      expect(isLinkActive('/demos', '/demos', 'my_queue')).toBe(true);
      expect(isLinkActive('/demos', '/demos', null)).toBe(true);
      expect(isLinkActive('/demos', '/demos/abc', null)).toBe(true);
    });

    it('lights up Meeting links, not Demos, on the meeting links page', () => {
      expect(isNavItemActive('/demos/meeting-links', '/demos/meeting-links')).toBe(true);
      expect(isNavItemActive('/demos', '/demos/meeting-links')).toBe(false);
      expect(isNavItemActive('/demos', '/demos/abc')).toBe(true);
    });

    it('starts the CEO with every section closed but Me and the current one', () => {
      const { menu, collapsed } = menuOf('CEO');
      expect(Object.keys(menu)).toEqual(['Me', 'Sales', 'Mentoring', 'People', 'Finance', 'Admin']);
      expect(menu.Me).not.toContain('My availability');
      expect(collapsed).toEqual(['sales', 'mentoring', 'people', 'finance', 'admin']);
      expect(menuOf('CEO', '/finance/bills').collapsed).not.toContain('finance');
      expect(menuOf('CEO', '/mentoring/classes').collapsed).not.toContain('mentoring');
    });

    it('leaves short menus open', () => {
      expect(menuOf('SALES_HEAD').collapsed).toEqual([]);
    });
  });

  describe('isLinkActive', () => {
    it('lights Employees on an employee page and nothing else for Performance', () => {
      expect(isLinkActive('/settings/employees', '/employees/abc')).toBe(true);
      expect(isLinkActive('/settings/performance', '/settings/performance')).toBe(true);
      expect(isLinkActive('/settings', '/settings/performance')).toBe(false);
    });
  });
});
