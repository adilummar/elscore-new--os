import { redirect } from 'next/navigation';

import { getSession } from '@/lib/api/auth';

import { DistributionHistory } from './DistributionHistory';

/** Who got which lead. For the Sales Head, not for a Sales Counsellor (owner decision 2026-12-30). */
export default async function DistributionHistoryPage() {
  const permissions = (await getSession())?.permissions ?? [];
  if (!permissions.includes('roundrobin.history.read.all') && !permissions.includes('roundrobin.history.read.team')) redirect('/sales');
  return <DistributionHistory />;
}
