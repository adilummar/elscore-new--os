import { Check, Clock } from 'lucide-react';

import { familyAdmission, waitingFor } from '@/lib/leads/family-admission';
import { cn } from '@/lib/utils';

/** Each child of the family with their own admission. Nothing when the lead's status already says it. */
export function FamilyChildren({ lead, showNextStep = false, className }: { lead: any; showNextStep?: boolean; className?: string }) {
  const family = familyAdmission(lead);
  if (!family) return null;
  return (
    <ul className={cn('flex flex-wrap gap-1.5', className)} aria-label="Admission of each child">
      {family.children.map((c) => {
        const next = !c.enrolled && showNextStep ? waitingFor(lead, c.id) : null;
        const Icon = c.enrolled ? Check : Clock;
        return (
          <li
            key={c.id}
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium',
              c.enrolled ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800',
            )}
          >
            <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{c.name}: {c.enrolled ? 'enrolled' : `not enrolled${next ? `, ${next}` : ''}`}</span>
          </li>
        );
      })}
    </ul>
  );
}
