"use server";

import { fetchApi } from '@/lib/api/client';
import { plainError } from '@/lib/errors/plain-error';

export type TutorRecordItem =
  | { kind: 'DEMO_REVIEW'; id: string; at: string; by: string | null; student: string | null; subjects: string[]; demoId: string; wentWell: string | null; needsImprovement: string | null }
  | { kind: 'OBSERVATION'; id: string; at: string; by: string | null; positive: string | null; negative: string | null }
  | { kind: 'MENTOR_FEEDBACK'; id: string; at: string; by: string | null; feedbackType: string; rating: number | null; remarks: string | null }
  | { kind: 'REVIEW_NOTE'; id: string; at: string; by: string | null; student: string | null; note: string }
  | {
      kind: 'COMPLAINT'; id: string; at: string; by: string | null; student: string | null; raisedBy: string; title: string;
      category: string; priority: string; status: string; description: string; resolution: string | null; resolvedAt: string | null;
    };

export type TutorRecord = {
  tutor: { id: string; tutorCode: string | null; name: string };
  summary: { demoReviews: number; observations: number; mentorFeedback: number; reviewNotes: number; complaints: number; openComplaints: number };
  items: TutorRecordItem[];
};

/** What the tutor themself gets back: the screen must then show nothing at all. */
export type Hidden = { hidden: true };

export type TutorComplaints = {
  total: number;
  open: number;
  items: Array<{ id: string; at: string; student: string | null; raisedBy: string; title: string; category: string; priority: string; status: string; description: string; resolution: string | null }>;
};

/** The complaints about a tutor, by profile id or user id. The tutor themself gets only "hidden". */
export async function getTutorComplaints(tutorId: string): Promise<{ ok: true; data: TutorComplaints | Hidden } | { ok: false; message: string }> {
  try {
    return { ok: true, data: await fetchApi<TutorComplaints | Hidden>(`/tutors/profile/${encodeURIComponent(tutorId)}/complaints`) };
  } catch (e: any) {
    return { ok: false, message: plainError(e, 'The complaints could not be loaded.') };
  }
}

/** Everything recorded about a tutor. The API allows it only with tutor.record.read (never tutors). */
export async function getTutorRecord(tutorProfileId: string): Promise<{ ok: true; data: TutorRecord | Hidden } | { ok: false; message: string }> {
  try {
    return { ok: true, data: await fetchApi<TutorRecord | Hidden>(`/tutors/profile/${encodeURIComponent(tutorProfileId)}/record`) };
  } catch (e: any) {
    return { ok: false, message: plainError(e, 'The tutor record could not be loaded.') };
  }
}
