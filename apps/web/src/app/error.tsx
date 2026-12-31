'use client';

import * as React from 'react';
import { Button } from '@/components/ui/Button';
import { OUTDATED_PAGE_MESSAGE, plainError } from '@/lib/errors/plain-error';

const REFRESHED_AT = 'elscore:refreshed-at';

/**
 * Shown when a page cannot load, for example while the system is being updated. The person stays signed in.
 * After an update an open tab still asks for the old files: it refreshes by itself, at most once a minute.
 */
export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  const message = plainError(error, 'The system may be restarting. Wait a few seconds, then try again.');
  React.useEffect(() => {
    if (message !== OUTDATED_PAGE_MESSAGE) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem(REFRESHED_AT) ?? 0) < 60_000) return;
      sessionStorage.setItem(REFRESHED_AT, String(Date.now()));
    } catch {
      return; // Without storage it could refresh for ever.
    }
    window.location.reload();
  }, [message]);
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <h1 className="text-xl font-semibold text-slate-900">This page could not load</h1>
      <p className="max-w-sm text-sm text-slate-600">{message}</p>
      <Button onClick={() => window.location.reload()}>Try again</Button>
    </main>
  );
}
