import * as React from 'react';

const STEPS = [
  { id: 'VALID_DEMO', label: 'Booked' },
  { id: 'PREPARATION', label: 'Guidelines' },
  { id: 'TUTOR_ASSIGNED', label: 'Tutor' },
  { id: 'LINK_SHARED', label: 'Link' },
  { id: 'PARENT_CONFIRMATION', label: 'Parent confirmed' },
  { id: 'COMPLETED', label: 'Completed' },
];

/** How far a demo has come, as one thin bar of six parts. A cancelled or no-show demo is on no step, so nothing shows. */
export function DemoSteps({ stage }: { stage: string }) {
  const at = STEPS.findIndex((s) => s.id === stage);
  if (at < 0) return null;
  return (
    <div>
      {/* On a phone the six names do not fit, so the step reached is named once. */}
      <p className="mb-2 text-sm font-medium text-slate-800 sm:hidden" aria-hidden="true">Step {at + 1} of {STEPS.length}: {STEPS[at].label}</p>
      <ol aria-label="Demo steps" className="grid grid-cols-6 gap-1.5">
        {STEPS.map((s, i) => (
          <li key={s.id} aria-current={i === at ? 'step' : undefined}>
            <span aria-hidden="true" className={`block h-1.5 rounded-full ${i <= at ? 'bg-brand-600' : 'bg-slate-200'}`} />
            <span className={`sr-only text-xs sm:not-sr-only sm:mt-1.5 sm:block ${i === at ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>{s.label}</span>
            <span className="sr-only">{i <= at ? 'done' : 'not yet'}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
