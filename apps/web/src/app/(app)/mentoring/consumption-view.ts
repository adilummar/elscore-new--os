/**
 * A class is consumed twice, once for each side, and the two never wait on each other.
 * Student: as soon as the Mentor verified it for more than 0 minutes.
 * Tutor: once the Mentor verified it and the tutor completed their own steps, in either order. Their pay counts only these classes.
 * Nothing here decides anything: it puts what the API sent into words.
 */
export type TutorPay = 'RECORDED' | 'WAITING_FOR_TUTOR' | 'WAITING_FOR_MENTOR' | 'NONE';
export interface ConsumptionFacts { consumption?: 'CONSUMED' | 'NOT_CONSUMED'; tutorPay?: TutorPay }

export const studentConsumed = (c: ConsumptionFacts) => c.consumption === 'CONSUMED';
/** A class corrected to 0 minutes keeps its pay record, but it is no longer consumed for anyone. */
export const tutorConsumed = (c: ConsumptionFacts) => studentConsumed(c) && c.tutorPay === 'RECORDED';
/** Consumed for the student, while the tutor still has steps to do. Shown for information only. */
export const tutorStepsPending = (c: ConsumptionFacts) => studentConsumed(c) && c.tutorPay === 'WAITING_FOR_TUTOR';

export const studentConsumptionText = (c: ConsumptionFacts) => (studentConsumed(c) ? 'Student: consumed' : 'Student: not consumed');
export const tutorConsumptionText = (c: ConsumptionFacts) => (tutorConsumed(c) ? 'Tutor: consumed' : tutorStepsPending(c) ? 'Tutor: steps pending' : 'Tutor: not consumed');
