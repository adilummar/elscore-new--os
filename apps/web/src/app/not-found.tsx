import Link from 'next/link';

/** Shown for a wrong address, or a record that is gone or not open to this person. */
export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <h1 className="text-xl font-semibold text-slate-900">This page could not be found</h1>
      <p className="max-w-sm text-sm text-slate-600">It may have been moved or removed, or it is not open to you.</p>
      <Link href="/" className="inline-flex min-h-[44px] items-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700">Go to the home page</Link>
    </main>
  );
}
