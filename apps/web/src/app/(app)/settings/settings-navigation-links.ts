export interface SettingsNavLink {
  name: string;
  href: string;
}

/**
 * The tabs of the Settings area: system administration only. The HR pages that live at /settings/* (Employees, Payroll,
 * Vacancies, Candidates, Onboarding, Performance) have their own sidebar links under People, Finance and Me, so they are not
 * repeated here: one place to find each page.
 */
export function getSettingsNavigationLinks(hasPermission: (permission: string) => boolean): SettingsNavLink[] {
  return [
    { name: 'Overview', href: '/settings' },
    ...(hasPermission('user.read') ? [{ name: 'Users', href: '/settings/users' }] : []),
    ...(hasPermission('role.read') ? [{ name: 'Roles', href: '/settings/roles' }] : []),
    ...(hasPermission('role.read') ? [{ name: 'Permissions', href: '/settings/permissions' }] : []),
    ...(hasPermission('role.assign') ? [{ name: 'Delegations', href: '/settings/delegations' }] : []),
    ...(hasPermission('pricing.manage') ? [{ name: 'Pricing', href: '/settings/pricing' }] : []),
    ...(hasPermission('reference.manage') ? [{ name: 'Reference Data', href: '/settings/reference-data' }] : []),
    ...(hasPermission('attendance.settings.manage') ? [{ name: 'Working hours', href: '/settings/working-hours' }] : []),
    ...(hasPermission('attendance.settings.manage') ? [{ name: 'Attendance', href: '/settings/attendance' }] : []),
    ...(hasPermission('mentoring.template.manage') ? [{ name: 'Mentoring Activities', href: '/settings/mentoring-activities' }] : []),
    ...(hasPermission('audit.view') ? [{ name: 'Audit', href: '/settings/audit' }] : [])
  ];
}

/** The HR pages kept at /settings/* for their addresses. They show no Settings tabs, as they are reached from the sidebar. */
export const SETTINGS_HR_PATHS = [
  '/settings/employees',
  '/settings/payroll',
  '/settings/vacancies',
  '/settings/candidates',
  '/settings/onboarding',
  '/settings/performance',
];

const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + '/');

/** Whether the Settings tabs belong on this page: any Settings page except the Overview hub and the HR pages. */
export function showsSettingsTabs(pathname: string): boolean {
  return pathname !== '/settings' && !SETTINGS_HR_PATHS.some((p) => under(pathname, p));
}

/** Whether a tab is the current page, its sub-pages included (a role's own page lights Roles). */
export function isSettingsTabActive(href: string, pathname: string): boolean {
  return href === '/settings' ? pathname === href : under(pathname, href);
}
