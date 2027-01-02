/** One demo in a student's list, as the API sends it. */
export interface StudentDemoView {
  id: string;
  businessId: string;
  at: string;
  status: string;
  subjects: string[];
  tutor: string | null;
  coordinator: string | null;
  cancelReason: string | null;
  rating: number | null;
  report: Array<{ label: string; text: string }>;
  canOpen: boolean;
}

const RESULTS: Record<string, { label: string; className: string }> = {
  COMPLETED: { label: 'Completed', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  NO_SHOW: { label: 'No-Show', className: 'border-rose-200 bg-rose-50 text-rose-800' },
  CANCELLED: { label: 'Cancelled', className: 'border-slate-300 bg-slate-100 text-slate-700' },
};

/** How a demo ended; anything still open is only booked. */
export const demoResult = (status: string) => RESULTS[status] ?? { label: 'Booked', className: 'border-blue-200 bg-blue-50 text-blue-800' };

/**
 * The tutor of a lead's demo: whoever is assigned to its sessions, else the tutor kept on the demo itself.
 * Undefined while nobody is assigned.
 */
export function demoTutorName(sessions: any[] | null | undefined, kept?: any): string | undefined {
  const nameOf = (t: any): string => [t?.employee?.firstName, t?.employee?.lastName].filter(Boolean).join(' ').trim() || t?.email || '';
  const assigned = (sessions ?? []).flatMap((s) => (s.tutorAssignments ?? []).filter((a: any) => a.status === 'ACTIVE').map((a: any) => nameOf(a.tutor)));
  return [...new Set(assigned.filter(Boolean))].join(', ') || nameOf(kept) || undefined;
}
