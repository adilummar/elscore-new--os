import * as React from 'react';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/api/auth';
import CeoDashboard from '@/components/dashboard/CeoDashboard';
import OperationalDashboard from '@/components/dashboard/OperationalDashboard';
import MentorDashboard from '@/components/dashboard/MentorDashboard';
import HeadDashboard from '@/components/dashboard/HeadDashboard';
import TutorHome from '@/components/dashboard/TutorHome';
import DemoHome from '@/components/dashboard/DemoHome';
import { homeFor } from '@/components/dashboard/home-for';

/** Each person lands on the home of the role they are working in; see homeFor for the rules. */
export default async function DashboardPage({ searchParams }: { searchParams: { from?: string; to?: string; period?: string } }) {
  const user = await getSession();
  const home = homeFor(user?.permissions || [], user?.roles || []);

  switch (home) {
    case 'ceo':
      return <CeoDashboard searchParams={searchParams} />;
    case 'mentor':
      return <MentorDashboard searchParams={searchParams} />;
    case 'mentoring-head':
      // A dashboard of decisions: approvals, stuck workflows, complaints, capacity.
      return <HeadDashboard />;
    case 'hr':
      // For HR the Tutor hiring page is the home.
      return redirect('/tutor-hr/hiring');
    case 'tutor':
      return <TutorHome />;
    case 'demo':
      return <DemoHome />;
    case 'finance':
      // The Finance Home already shows what waits on the person, the period's totals and collections.
      return redirect('/finance');
    default:
      return <OperationalDashboard searchParams={searchParams} />;
  }
}
