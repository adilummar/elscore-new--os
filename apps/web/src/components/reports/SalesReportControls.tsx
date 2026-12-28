'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Download } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { monthLabel, monthOptions, teamCsv, type SalesReport } from '@/lib/reports/sales-report';

export function SalesReportControls({ report }: { report: Pick<SalesReport, 'month' | 'person' | 'team' | 'rows'> }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = React.useTransition();

  const show = (name: 'month' | 'person', value: string) => {
    const params = new URLSearchParams(searchParams?.toString() ?? '');
    if (value) params.set(name, value);
    else params.delete(name);
    startTransition(() => router.push(`${pathname}?${params.toString()}`, { scroll: false }));
  };

  const download = () => {
    // The mark at the start makes Excel read names in other scripts correctly.
    const url = URL.createObjectURL(new Blob(['\uFEFF', teamCsv(report)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `Sales-team-${report.month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-wrap items-end gap-3" aria-busy={pending}>
      <label className="w-44 text-xs font-medium text-slate-600">
        Month
        <Select className="mt-1" value={report.month} disabled={pending} onChange={(e) => show('month', e.target.value)}>
          {monthOptions(report.month).map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </Select>
      </label>
      <label className="w-48 text-xs font-medium text-slate-600">
        Person
        <Select className="mt-1" value={report.person ?? ''} disabled={pending} onChange={(e) => show('person', e.target.value)}>
          <option value="">Whole team</option>
          {report.team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
      </label>
      <Button type="button" variant="outline" onClick={download}>
        <Download className="mr-2 h-4 w-4" aria-hidden /> Download for Excel
      </Button>
    </div>
  );
}
