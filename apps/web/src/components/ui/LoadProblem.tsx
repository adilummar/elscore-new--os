import { Button } from './Button';

/** Stands in for a page whose data is not there yet: loading, or the reason it did not load with a way to try again. */
export function LoadProblem({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  if (!error) return <p role="status" className="p-8 text-center text-sm text-slate-600">Loading...</p>;
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center text-sm text-red-700">
      <p>{error}</p>
      <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>
    </div>
  );
}
