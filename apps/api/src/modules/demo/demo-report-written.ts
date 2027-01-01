/**
 * Until 2027-01-01 completing a demo saved ready-made text wherever the coordinator left the roadmap or the academic
 * plan empty, and everyone read it as the coordinator's own. New reports keep those fields empty ('' or 0, because the
 * columns are required). Older reports still hold the text, so it is taken out when they are read.
 */
const READY_MADE_ROADMAP = {
  recommendationPlan: '4-week foundational plan (1 month)',
  recommendedClassCount: 8,
  recommendedFrequency: '2 classes/week',
  preferredTiming: 'Evening (5:00 PM - 7:00 PM)',
};
const READY_MADE_PLAN = {
  learningGoal: 'Master core foundational concepts and improve problem-solving',
  targetChapters: 'Chapters 1-3 curriculum coverage',
  studyApproach: 'Interactive conceptual walkthrough with practice exercises',
  milestones: 'Week 2 progress checkpoint, Week 4 milestone assessment',
};

type Row = Record<string, unknown>;
type Emptied<T> = { [K in keyof T]: T[K] extends number ? number : string };

/** The ready-made fields of this row, each with its empty value. */
function readyMade<T extends Row>(row: Row | null | undefined, texts: T): Partial<Emptied<T>> {
  if (!row) return {};
  return Object.fromEntries(Object.entries(texts).filter(([k, v]) => row[k] === v).map(([k, v]) => [k, typeof v === 'number' ? 0 : ''])) as Partial<Emptied<T>>;
}

/** A coordinator can also type "8" or "2 classes/week", so a roadmap counts as ready-made only when its title is. */
export function readyMadeRoadmap(row: Row | null | undefined): Partial<Emptied<typeof READY_MADE_ROADMAP>> {
  return row?.recommendationPlan === READY_MADE_ROADMAP.recommendationPlan ? readyMade(row, READY_MADE_ROADMAP) : {};
}
export const readyMadePlan = (row: Row | null | undefined) => readyMade(row, READY_MADE_PLAN);

/** The booking with only what someone wrote in its roadmap and academic plan; null for a part nobody filled in. */
export function onlyWritten<T extends { roadmap?: any; academicPlan?: any } | null | undefined>(booking: T): T {
  if (!booking) return booking;
  const oldRoadmap = booking.roadmap as Row | null | undefined;
  const oldPlan = booking.academicPlan as Row | null | undefined;
  const roadmap = oldRoadmap && { ...oldRoadmap, ...readyMadeRoadmap(oldRoadmap) };
  const plan = oldPlan && { ...oldPlan, ...readyMadePlan(oldPlan) };
  const some = (row: Row, keys: string[]) => keys.some((k) => row[k]);
  return {
    ...booking,
    ...('roadmap' in booking ? { roadmap: roadmap && some(roadmap, [...Object.keys(READY_MADE_ROADMAP), 'remarks', 'recommendedSubjects']) ? roadmap : null } : {}),
    ...('academicPlan' in booking ? { academicPlan: plan && some(plan, Object.keys(READY_MADE_PLAN)) ? plan : null } : {}),
  };
}
