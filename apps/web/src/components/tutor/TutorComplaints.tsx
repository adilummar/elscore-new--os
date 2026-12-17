'use client';

import * as React from 'react';

import { usePermissions } from '@/components/providers/AuthProvider';

import { getTutorComplaints, type Hidden, type TutorComplaints as Data } from './tutor-record-actions';

const plain = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
const fmt = (iso: string) => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));

/** The complaints about one tutor: a short count that opens into the list. */
export function TutorComplaintsView({ data, name, startOpen = false }: { data: Data; name?: string; startOpen?: boolean }) {
  const [open, setOpen] = React.useState(startOpen);
  const about = name ? `about ${name}` : 'about this tutor';
  if (data.total === 0) return <p className="text-xs text-slate-500">No complaints {about}.</p>;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={`rounded-md border px-2.5 py-1.5 text-left text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${data.open > 0 ? 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100' : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'}`}
      >
        {data.total} {data.total === 1 ? 'complaint' : 'complaints'} {about}, {data.open} open. {open ? 'Hide' : 'View'}
      </button>
      {open && (
        <ol className="mt-2 space-y-2" aria-label={`Complaints ${about}`}>
          {data.items.map((c) => (
            <li key={c.id} className="rounded-md border border-slate-200 bg-white p-2.5 text-left">
              <p className="text-sm font-medium text-slate-900">{c.title}</p>
              <p className="text-xs text-slate-600">
                {fmt(c.at)}. {c.raisedBy === 'MENTOR' ? 'Raised by the Mentor' : 'From the parent'}{c.student ? `, ${c.student}` : ''}. {plain(c.category)}, {plain(c.priority)} priority. Status: {plain(c.status)}.
              </p>
              <p className="mt-1 whitespace-pre-line text-sm text-slate-800">{c.description}</p>
              {c.resolution && <p className="mt-1 text-sm text-slate-700"><span className="font-medium">Resolved:</span> {c.resolution}</p>}
            </li>
          ))}
          <li className="list-none text-xs text-slate-500">Staff only. The tutor never sees these.</li>
        </ol>
      )}
    </div>
  );
}

/** For staff checking a tutor. Shows nothing to a tutor: they do not hold tutor.feedback.read, and the API answers them with "hidden". */
export function TutorComplaints({ tutorId, name }: { tutorId: string; name?: string }) {
  const { hasPermission } = usePermissions();
  const allowed = hasPermission('tutor.feedback.read');
  const [data, setData] = React.useState<Data | Hidden | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!allowed || !tutorId) return;
    let live = true;
    setData(null);
    setError(null);
    getTutorComplaints(tutorId).then((r) => {
      if (!live) return;
      if (r.ok) setData(r.data);
      else setError(r.message);
    });
    return () => { live = false; };
  }, [allowed, tutorId]);

  if (!allowed) return null;
  if (error) return <p role="alert" className="text-xs text-red-700">{error}</p>;
  // Nothing while loading either: a tutor must not see even the word.
  if (!data || 'hidden' in data) return null;
  return <TutorComplaintsView data={data} name={name} />;
}
