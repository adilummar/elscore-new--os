import { getTutorAvailability, mentoringApi, saveTutorAvailability } from '../../mentoring-client';
import { AssignmentView, CandidateList, DemoCoordinatorView, DemoTutorView, TutorTools } from '../../tutor-types';

interface WorkspaceLike { activation?: { meetLink?: string | null }; tutorAssignments?: unknown; demoTutors?: unknown; demoCoordinators?: unknown; timeZone?: string; viewer?: { canManageSubjects?: boolean; canEditHandover?: boolean; canEditMeetLink?: boolean; canManageTutorAvailability?: boolean; lockedSubjectIds?: string[] } }

/** Choosing a tutor for each subject. Every call goes to the API, which checks availability again before it saves. */
export function tutorToolsFor(base: string, ws: WorkspaceLike, load: () => Promise<void>, setNotice: (text: string) => void): TutorTools {
  const viewer = ws.viewer ?? {};
  return {
    assignments: (Array.isArray(ws.tutorAssignments) ? ws.tutorAssignments : []) as AssignmentView[],
    demoTutors: (Array.isArray(ws.demoTutors) ? ws.demoTutors : []) as DemoTutorView[],
    demoCoordinators: (Array.isArray(ws.demoCoordinators) ? ws.demoCoordinators : []) as DemoCoordinatorView[],
    timeZone: ws.timeZone,
    canAssign: Boolean(viewer.canManageSubjects ?? viewer.canEditHandover),
    lockedSubjectIds: viewer.lockedSubjectIds ?? [],
    canEditMeetLink: Boolean(viewer.canEditMeetLink),
    meetLink: ws.activation?.meetLink ?? null,
    setMeetLink: async (link) => {
      await mentoringApi(`${base}/meet-link`, 'PUT', { link });
      setNotice('Meet link saved.');
      await load();
    },
    canManageAvailability: Boolean(viewer.canManageTutorAvailability),
    loadCandidates: (subjectId) => mentoringApi(`${base}/schedule/subjects/${subjectId}/tutors`) as Promise<CandidateList>,
    previewCandidates: (subjectId, draft) => mentoringApi(`${base}/schedule/subjects/${subjectId}/tutors/preview`, 'POST', { subject: draft }) as Promise<CandidateList>,
    assign: async (subjectId, tutorProfileId) => {
      await mentoringApi(`${base}/schedule/subjects/${subjectId}/tutor`, 'PUT', { tutorProfileId });
      setNotice('Tutor assigned.');
      await load();
    },
    remove: async (subjectId, reason) => {
      await mentoringApi(`${base}/schedule/subjects/${subjectId}/tutor/remove`, 'POST', { reason: reason ?? null });
      setNotice('Tutor removed.');
      await load();
    },
    loadAvailability: (tutorProfileId) => getTutorAvailability(tutorProfileId),
    saveAvailability: async (tutorProfileId, windows) => {
      await saveTutorAvailability(tutorProfileId, windows);
      setNotice('Tutor availability saved.');
      await load();
    },
  };
}
