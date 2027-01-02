import { PrismaService } from '../../common/prisma/prisma.service';

import { onlyWritten } from './demo-report-written';

/** One demo in a student's list: what it was, who ran it and how it went. */
export interface StudentDemoView {
  /** The id the demo page opens with. */
  id: string;
  businessId: string;
  at: Date;
  status: string;
  subjects: string[];
  tutor: string | null;
  coordinator: string | null;
  cancelReason: string | null;
  rating: number | null;
  /** What the report says about the student, as label and text. Never the coordinator's review of the tutor. */
  report: Array<{ label: string; text: string }>;
  /** Whether this viewer may open the demo's own page. */
  canOpen: boolean;
}

/** Decides whether the viewer may open a demo, from the people on it. */
export type CanOpenDemo = (people: { coordinatorId: string | null; bookedByUserId: string | null; tutorIds: string[] }) => boolean;

const person = { select: { email: true, employee: { select: { firstName: true, lastName: true } } } } as const;
type Person = { email: string; employee: { firstName: string; lastName: string } | null } | null | undefined;
const nameOf = (p: Person): string | null => (p ? [p.employee?.firstName, p.employee?.lastName].filter(Boolean).join(' ').trim() || p.email : null);
const unique = (names: Array<string | null | undefined>) => [...new Set(names.filter((n): n is string => !!n))];

type Texts = Record<string, unknown> | null | undefined;
const LINES: Array<[string, 'feedback' | 'roadmap' | 'plan', string[]]> = [
  ['How it went', 'feedback', ['comments', 'studentPerformance']],
  ['Strengths', 'feedback', ['strengths']],
  ['To improve', 'feedback', ['weaknesses']],
  ['Recommendations', 'feedback', ['tutorRecommendations']],
  ['Academic assessment', 'feedback', ['academicAssessment']],
  ['Parent feedback', 'feedback', ['parentFeedback']],
  ['Suggested plan', 'roadmap', ['recommendationPlan']],
  ['Learning goal', 'plan', ['learningGoal']],
  ['Chapters', 'plan', ['targetChapters']],
  ['Milestones', 'plan', ['milestones']],
];

function reportOf(from: { feedback: Texts; roadmap: Texts; plan: Texts }): StudentDemoView['report'] {
  return LINES.flatMap(([label, part, keys]) => {
    const text = keys.map((k) => from[part]?.[k]).find((v): v is string => typeof v === 'string' && v.trim() !== '');
    return text ? [{ label, text: text.trim() }] : [];
  });
}

/** Every demo of a student, the newest first, cancelled and missed ones included. */
export async function studentDemos(
  db: Pick<PrismaService, 'demoBooking' | 'demo'>,
  studentId: string,
  canOpen: CanOpenDemo = () => false,
): Promise<StudentDemoView[]> {
  const [bookings, demos] = await Promise.all([
    db.demoBooking.findMany({
      where: { studentId },
      include: {
        coordinator: person,
        feedbackRecord: true,
        roadmap: true,
        academicPlan: true,
        sessions: {
          orderBy: { sessionOrder: 'asc' },
          include: { subject: { select: { name: true } }, tutorAssignments: { where: { status: 'ACTIVE' }, include: { tutor: person } } },
        },
      },
    }),
    db.demo.findMany({ where: { studentId }, include: { subject: { select: { name: true } }, tutor: person, feedback: true } }),
  ]);

  const fromBookings = bookings.map((raw) => {
    const b = onlyWritten(raw);
    const old = demos.find((d) => d.id === b.legacyDemoId);
    const assigned = b.sessions.flatMap((s) => s.tutorAssignments);
    const tutors = unique(assigned.map((a) => nameOf(a.tutor)));
    return {
      id: b.legacyDemoId ?? b.id,
      businessId: b.businessId,
      at: b.sessions[0]?.scheduledStart ?? b.scheduledDate,
      status: b.status,
      subjects: unique(b.sessions.map((s) => s.subject?.name)),
      tutor: tutors.join(', ') || nameOf(old?.tutor),
      coordinator: nameOf(b.coordinator),
      cancelReason: b.cancelReason,
      rating: b.feedbackRecord?.rating ?? null,
      report: reportOf({ feedback: b.feedbackRecord, roadmap: b.roadmap, plan: b.academicPlan }),
      canOpen: canOpen({ coordinatorId: b.coordinatorId, bookedByUserId: b.bookedByUserId, tutorIds: assigned.map((a) => a.tutorId) }),
    };
  });
  const booked = new Set(bookings.map((b) => b.legacyDemoId));
  const older = demos.filter((d) => !booked.has(d.id)).map((d) => ({
    id: d.id,
    businessId: d.businessId,
    at: d.scheduledAt,
    status: d.status,
    subjects: unique([d.subject?.name]),
    tutor: nameOf(d.tutor),
    coordinator: null,
    cancelReason: d.cancelReason,
    rating: d.feedback?.rating ?? null,
    report: reportOf({ feedback: d.feedback, roadmap: null, plan: null }),
    canOpen: canOpen({ coordinatorId: null, bookedByUserId: d.bookedByUserId, tutorIds: d.tutorId ? [d.tutorId] : [] }),
  }));
  return [...fromBookings, ...older].sort((a, b) => b.at.getTime() - a.at.getTime());
}
