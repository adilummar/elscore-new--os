/**
 * What the learning plan page shows and how a draft is turned into a request. The API decides every status and rule; this
 * file only arranges what it sent. Dates stay plain YYYY-MM-DD text so no time zone can move one.
 */
export type OverallStatus = 'NOT_STARTED' | 'DRAFT' | 'PENDING_REVIEW_DATE' | 'READY_FOR_REVIEW' | 'APPROVED';
export type SubjectStatus = 'NOT_STARTED' | 'DRAFT' | 'PENDING_END_DATE' | 'COMPLETE';

export interface SubjectPlanFields {
  /** Only in plans written before the description was dropped. */
  description: string;
  objectives: string;
  topics: string;
  outcomes: string;
  startsOn: string | null;
  endsOn: string | null;
}

export interface LearningPlanSubject {
  subjectId: string;
  subjectName: string;
  gradeName: string;
  status: SubjectStatus;
  plan: SubjectPlanFields | null;
}

export interface LearningPlanData {
  student: { id: string; name: string };
  status: OverallStatus;
  planStatus: 'DRAFT' | 'READY_FOR_REVIEW' | 'APPROVED' | null;
  period: { startsOn: string | null; endsOn: string | null };
  meeting: { id: string; date: string } | null;
  problems: string[];
  subjects: LearningPlanSubject[];
  stageStatus: string | null;
  canEdit: boolean;
}

export const OVERALL_LABELS: Record<OverallStatus, string> = {
  NOT_STARTED: 'Not started',
  DRAFT: 'Draft',
  PENDING_REVIEW_DATE: 'End date needed',
  READY_FOR_REVIEW: 'Ready to approve',
  APPROVED: 'Approved',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "10 Nov 2026" for 2026-11-10. */
export const formatDate = (d: string | null | undefined): string => (d ? `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : '');

export interface SubjectDraft {
  objectives: string;
  topics: string;
  outcomes: string;
}

/** What the Mentor is editing: one start and one end date, and three texts for each subject. */
export interface PlanDraft {
  startsOn: string;
  endsOn: string;
  subjects: Record<string, SubjectDraft>;
}

/** An older description is shown with the objectives, so nothing written earlier is lost. */
export function subjectDraftOf(subject: LearningPlanSubject): SubjectDraft {
  const p = subject.plan;
  return {
    objectives: [p?.description, p?.objectives].filter((t) => t?.trim()).join('\n'),
    topics: p?.topics ?? '',
    outcomes: p?.outcomes ?? '',
  };
}

export const draftOf = (data: LearningPlanData): PlanDraft => ({
  startsOn: data.period.startsOn ?? '',
  endsOn: data.period.endsOn ?? '',
  subjects: Object.fromEntries(data.subjects.map((s) => [s.subjectId, subjectDraftOf(s)])),
});

export const isDirty = (draft: PlanDraft, data: LearningPlanData): boolean => JSON.stringify(draft) !== JSON.stringify(draftOf(data));

export const payloadOf = (draft: PlanDraft) => ({
  startsOn: draft.startsOn,
  endsOn: draft.endsOn || null,
  subjects: Object.entries(draft.subjects).map(([subjectId, texts]) => ({ subjectId, ...texts })),
});

/** Why the plan cannot be saved yet, before asking the server. The server still decides. */
export function saveProblem(draft: PlanDraft): string | null {
  if (!draft.startsOn) return 'Choose the start date.';
  if (draft.endsOn && draft.endsOn < draft.startsOn) return 'The end date is before the start date.';
  return null;
}
