import * as React from 'react';
import { redirect } from 'next/navigation';

import { getSession } from '@/lib/api/auth';
import { maySeeEmployeeDirectory } from '@/lib/employees/directory-access';

export default async function EmployeesLayout({ children }: { children: React.ReactNode }) {
  if (!maySeeEmployeeDirectory(await getSession())) redirect('/staffs');
  return <>{children}</>;
}
