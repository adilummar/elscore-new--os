import { CheckCircle2, Clock, ListTodo, type LucideIcon } from 'lucide-react';
import type { PayState } from './earnings-view';

export interface Look { label: string; icon: LucideIcon; box: string; text: string }

/** One colour, icon and word per state, the same on My earnings and Class updates. */
export const LOOK: Record<PayState, Look> = {
  CONSUMED: { label: 'Consumed', icon: CheckCircle2, box: 'border-emerald-300 bg-emerald-100', text: 'text-emerald-800' },
  YOURS: { label: 'Finish your steps', icon: ListTodo, box: 'border-amber-300 bg-amber-100', text: 'text-amber-900' },
  MENTOR: { label: 'With your Mentor', icon: Clock, box: 'border-sky-300 bg-sky-100', text: 'text-sky-800' },
};
