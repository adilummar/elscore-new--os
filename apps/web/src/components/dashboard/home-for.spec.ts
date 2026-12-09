import { STAGING_ROLE_PERMISSIONS as P } from '../layout/sidebar-roles.fixture';
import { homeFor } from './home-for';

const as = (role: string) => homeFor(P[role], [role]);

describe('homeFor', () => {
  it('sends each staging role to its own home', () => {
    expect(as('CEO')).toBe('ceo');
    expect(as('SALES_COUNSELLOR')).toBe('sales');
    expect(as('SALES_HEAD')).toBe('sales');
    expect(as('MENTOR')).toBe('mentor');
    expect(as('MENTORING_HEAD')).toBe('mentoring-head');
    expect(as('HR_MANAGER')).toBe('hr');
    expect(as('TUTOR')).toBe('tutor');
    expect(as('DEMO_HEAD')).toBe('demo');
    expect(as('FINANCE_HEAD')).toBe('finance');
    expect(as('FINANCE_EXECUTIVE')).toBe('finance');
  });

  it('gives the demo home to Demo Admin and Demo Coordinator, whose permissions come from the seed', () => {
    expect(homeFor(['demo.read', 'demo.read_all', 'demo.manage_operations', 'demo.assign_tutor'], ['DEMO_ADMIN'])).toBe('demo');
    expect(homeFor(['demo.read', 'demo.read_assigned', 'demo.coordinate', 'demo.complete'], ['DEMO_COORDINATOR'])).toBe('demo');
  });

  it('keeps the tutor home for a tutor, who only sees the demos given to them', () => {
    expect(homeFor(['demo.read_assigned', 'demo.complete', 'tutor.portal.read'], ['TUTOR'])).toBe('tutor');
  });

  it('keeps the sales dashboard for anyone who also works leads', () => {
    expect(homeFor(['lead.read', 'finance.dashboard.read'], ['X'])).toBe('sales');
    expect(homeFor(['followup.read', 'tutor.portal.read'], ['X'])).toBe('sales');
  });

  it('falls back to the sales dashboard when nothing else matches', () => {
    expect(homeFor([], [])).toBe('sales');
  });
});
