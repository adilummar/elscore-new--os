'use client';

import { Button } from '@/components/ui/Button';
import { plainError } from '@/lib/errors/plain-error';

/** Shown when a page cannot load, for example while the system is being updated. The person stays signed in. */
export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <h1 className="text-xl font-semibold text-slate-900">This page could not load</h1>
      <p className="max-w-sm text-sm text-slate-600">{plainError(error, 'The system may be restarting. Wait a few seconds, then try again.')}</p>
      <Button onClick={() => window.location.reload()}>Try again</Button>
    </main>
  );
}
