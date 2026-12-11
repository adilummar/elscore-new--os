'use client';

import * as React from 'react';
import Link from 'next/link';
import { ExternalLink } from 'lucide-react';

import { usePermissions } from '@/components/providers/AuthProvider';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';

import { listMeetingLinks, saveMeetingLink, type DemoMeetingLink } from '../actions';

const PLATFORMS = [
  { id: 'GOOGLE_MEET', label: 'Google Meet' },
  { id: 'ZOOM', label: 'Zoom' },
  { id: 'TEAMS', label: 'MS Teams' },
  { id: 'OTHER', label: 'Other' },
];
const platformLabel = (id: string) => PLATFORMS.find((p) => p.id === id)?.label ?? id;

type Draft = { id: string | null; name: string; url: string; platform: string };
const EMPTY: Draft = { id: null, name: '', url: '', platform: 'GOOGLE_MEET' };

/**
 * The Demo Head's list of saved meeting links (Link 1, Link 2, ...). The Demo team picks one when sharing a demo's link.
 * Links are switched off rather than deleted, and a demo keeps the address it was given.
 */
export default function MeetingLinksPage() {
  const { hasPermission } = usePermissions();
  const canManage = hasPermission('demo.meeting_link.manage');
  const [links, setLinks] = React.useState<DemoMeetingLink[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    const r = await listMeetingLinks(true);
    if (r.success) {
      setLinks(r.data);
      setError(null);
    } else setError(r.error);
  }, []);

  React.useEffect(() => {
    if (canManage) load();
  }, [canManage, load]);

  if (!canManage) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <p className="text-sm text-slate-600">Only the Demo Head manages the saved meeting links.</p>
      </div>
    );
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    if (!draft.name.trim()) return setFormError('Give the link a name, for example Link 1.');
    try {
      const u = new URL(draft.url.trim());
      if (!/^https?:$/.test(u.protocol)) throw new Error();
    } catch {
      return setFormError('Enter the full meeting link, starting with https://');
    }
    setBusy(true);
    const r = await saveMeetingLink(draft.id, { name: draft.name.trim(), url: draft.url.trim(), platform: draft.platform });
    setBusy(false);
    if (!r.success) return setFormError(r.error);
    setDraft(null);
    setFormError(null);
    load();
  };

  const toggle = async (link: DemoMeetingLink) => {
    setBusy(true);
    const r = await saveMeetingLink(link.id, { isActive: !link.isActive });
    setBusy(false);
    if (!r.success) setError(r.error);
    load();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/demos" className="text-sm text-slate-500 hover:text-slate-700">&larr; Demos</Link>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Meeting links</h1>
          <p className="text-sm text-slate-500">
            Saved rooms the Demo team picks when sharing a demo&apos;s link. Changing a link here does not change demos that already have it.
          </p>
        </div>
        {!draft && <Button onClick={() => { setDraft({ ...EMPTY, name: `Link ${(links?.length ?? 0) + 1}` }); setFormError(null); }}>Add a link</Button>}
      </div>

      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {draft && (
        <Card>
          <CardHeader><CardTitle>{draft.id ? 'Edit link' : 'New link'}</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={save} className="space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
                <div>
                  <label htmlFor="ml-name" className="mb-1 block text-xs font-medium text-slate-700">Name</label>
                  <Input id="ml-name" value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Link 1" />
                </div>
                <div>
                  <label htmlFor="ml-url" className="mb-1 block text-xs font-medium text-slate-700">Meeting link</label>
                  <Input id="ml-url" type="url" value={draft.url} maxLength={500} onChange={(e) => setDraft({ ...draft, url: e.target.value })} placeholder="https://meet.google.com/xxx-yyyy-zzz" />
                </div>
              </div>
              <fieldset>
                <legend className="mb-1 block text-xs font-medium text-slate-700">Platform</legend>
                <div className="flex flex-wrap gap-2">
                  {PLATFORMS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={draft.platform === p.id}
                      onClick={() => setDraft({ ...draft, platform: p.id })}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${draft.platform === p.id ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-xs text-slate-500">Google Meet, Zoom and Teams links are recognised from the address.</p>
              </fieldset>
              {formError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => { setDraft(null); setFormError(null); }}>Cancel</Button>
                <Button type="submit" isLoading={busy}>Save link</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        {links === null && !error ? (
          <CardContent className="p-6 text-sm text-slate-500">Loading the saved links…</CardContent>
        ) : links && links.length === 0 ? (
          <CardContent className="p-6 text-sm text-slate-500">No saved links yet. Add Link 1 to get started.</CardContent>
        ) : (
          <ul className="divide-y divide-slate-100">
            {(links ?? []).map((l) => (
              <li key={l.id} className={`flex flex-wrap items-center justify-between gap-3 p-4 ${l.isActive ? '' : 'bg-slate-50 text-slate-500'}`}>
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">
                    {l.name}
                    <span className="ml-2 text-xs font-normal text-slate-500">{platformLabel(l.platform)}</span>
                    {!l.isActive && <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-600">Switched off</span>}
                  </p>
                  <a href={l.url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 truncate text-sm text-blue-700 hover:underline">
                    <span className="truncate">{l.url}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  </a>
                </div>
                <div className="flex gap-2">
                  {l.isActive && (
                    <Button size="sm" variant="outline" onClick={() => { setDraft({ id: l.id, name: l.name, url: l.url, platform: l.platform }); setFormError(null); }}>
                      Edit
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => toggle(l)}>
                    {l.isActive ? 'Switch off' : 'Switch on'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
