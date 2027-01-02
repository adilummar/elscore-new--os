"use client";

import * as React from 'react';

import { StudentDemoList } from '@/components/demo/StudentDemoList';
import type { StudentDemoView } from '@/lib/demo/student-demo-view';

import { mentoringApi } from '../../mentoring-client';

/** Every demo the student had before and after joining, so the Mentor can read how each one went. */
export function DemosPanel({ activationId }: { activationId: string }) {
  const [demos, setDemos] = React.useState<StudentDemoView[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let live = true;
    mentoringApi(`/mentoring/students/${activationId}/demos`)
      .then((d: StudentDemoView[]) => { if (live) { setDemos(d); setError(null); } })
      .catch((e: unknown) => { if (live) setError(e instanceof Error && e.message ? e.message : 'The demos could not be loaded.'); });
    return () => { live = false; };
  }, [activationId]);
  if (error) return <p role="alert" className="text-sm text-red-700">{error}</p>;
  if (!demos) return <p className="text-sm text-slate-600">Loading the demos</p>;
  if (demos.length === 0) return <p className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">No demos yet.</p>;
  return <StudentDemoList demos={demos} />;
}
