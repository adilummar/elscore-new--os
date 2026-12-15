import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

import { getSession } from '@/lib/api/auth';
import { financeAccess } from '@/lib/finance/access';
import { financeApi } from '@/lib/finance/api';
import type { StudentOption } from '@/lib/finance/money-in';

import { CreateBillForm, type BillFormStart } from '../../components/CreateBillForm';

interface SearchParams {
  /** Student id, when coming from a student's account. */
  student?: string;
  /** ADDITIONAL_HOURS when billing hours taught beyond what was bought. */
  type?: string;
  hours?: string;
  /** Where to go back to, when coming from a Mentoring student (only that page is accepted). */
  from?: string;
}

/** The student to start with, if this person may bill them (a Mentor: their own students); anything else starts an empty form. */
async function startingStudent(id: string | undefined): Promise<StudentOption | null> {
  if (!id) return null;
  try {
    return await financeApi.billableStudent(id);
  } catch {
    return null;
  }
}

export default async function NewBillPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await getSession();
  const access = financeAccess(user?.permissions ?? []);

  if (!access.canCreateBill) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-xl font-semibold text-slate-900">You can&apos;t create bills</h1>
        <p className="mt-2 text-sm text-slate-500">Bills are created by Sales and Academics.</p>
      </div>
    );
  }

  const student = await startingStudent(searchParams.student);
  const extraHours = searchParams.type === 'ADDITIONAL_HOURS';
  const start: BillFormStart | undefined =
    student || extraHours
      ? {
          student,
          billType: extraHours ? 'ADDITIONAL_HOURS' : undefined,
          hours: extraHours && searchParams.hours && /^\d{1,6}(\.\d{1,2})?$/.test(searchParams.hours) ? searchParams.hours : undefined,
        }
      : undefined;
  const back = student && access.canStudentAccounts
    ? { href: `/finance/students/${student.id}`, label: student.name }
    : searchParams.from && /^\/mentoring\/students\/[\w-]+(\?tab=payment)?$/.test(searchParams.from)
      ? { href: searchParams.from, label: student?.name ?? 'Back to the student' }
      : { href: '/finance/money-in', label: 'Money in' };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href={back.href} className="inline-flex min-h-[44px] items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {back.label}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900">{extraHours ? 'Bill extra hours' : 'New bill'}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {extraHours
            ? 'For hours already taught beyond what the student bought. The hours are added to what was bought, and the student account shows the bill as created.'
            : 'Finance sees it as soon as you create it. Payments are added from the bill.'}
        </p>
      </div>
      <CreateBillForm departments={[...access.createDepartments]} start={start} />
    </div>
  );
}
