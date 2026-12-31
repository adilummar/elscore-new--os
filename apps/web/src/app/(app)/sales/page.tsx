import * as React from 'react';
import { getSession } from '@/lib/api/auth';
import { CeoSalesView } from '@/components/ceo/CeoSalesView';
import { MyWorkToday } from './components/MyWorkToday';
import { SalesTodayView } from './components/SalesTodayView';
import { SalesHeadWorkspace } from './components/SalesHeadWorkspace';
import { SalesCounsellorWorkspace } from './components/SalesCounsellorWorkspace';

export default async function SalesOverviewPage({ searchParams }: { searchParams: { from?: string; to?: string; period?: string } }) {
  const user = await getSession();
  const permissions = user?.permissions || [];
  
  const isCeo = permissions.includes('analytics.ceo.read');
  const isSalesHead = permissions.includes('lead.read-all');

  if (isCeo) {
    return (
      <div className="max-w-7xl mx-auto">
        <CeoSalesView searchParams={searchParams} />
      </div>
    );
  }

  // The Sales Head opens on today. Months are in Reports.
  if (permissions.includes('target.read.team')) return <SalesTodayView />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Sales Workspace</h1>
      </div>

      {!isSalesHead && permissions.includes('target.read.own') && <MyWorkToday />}
      {isSalesHead ? <SalesHeadWorkspace /> : <SalesCounsellorWorkspace />}
    </div>
  );
}
