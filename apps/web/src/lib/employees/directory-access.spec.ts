import { financeAccess } from '@/lib/finance/access';
import { STAGING_ROLE_PERMISSIONS } from '@/components/layout/sidebar-roles.fixture';

import { maySeeEmployeeDirectory } from './directory-access';

const as = (role: string) => ({ roles: [role], permissions: STAGING_ROLE_PERMISSIONS[role] });

describe('what the Sales Head does not see', () => {
  it('the company employee list', () => {
    expect(maySeeEmployeeDirectory(as('SALES_HEAD'))).toBe(false);
    expect(maySeeEmployeeDirectory({ roles: ['SALES_HEAD', 'HR_MANAGER'], permissions: ['employee.read-all'] })).toBe(true);
    expect(maySeeEmployeeDirectory(as('MENTOR'))).toBe(true);
  });

  it('God View', () => {
    expect(STAGING_ROLE_PERMISSIONS.SALES_HEAD).not.toContain('god-view.enter');
  });

  it('a department filter, unlike Finance', () => {
    expect(financeAccess(['finance.bill.read.sales', 'finance.bill.create.sales', 'finance.receivable.work']).canFilterDepartments).toBe(false);
    expect(financeAccess(['finance.bill.read.all']).canFilterDepartments).toBe(true);
    expect(financeAccess(['finance.receivable.read']).canFilterDepartments).toBe(true);
    expect(financeAccess(['finance.bill.read.sales', 'finance.bill.read.academics']).canFilterDepartments).toBe(true);
  });
});
