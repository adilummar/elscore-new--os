/**
 * Records the Mentor's first three class stages (Before Class, After Class, Actual Time) straight in the fake database, for tests that are
 * about something else than the stages. The rule itself is tested in class-stage.spec.ts and mentoring-class-workspace.service.spec.ts.
 */
export function finishStages(db: any, sessionId: string): void {
  const session = db.rows('mentoringClassSession').find((s: any) => s.id === sessionId);
  if (!session) return;
  for (const stage of ['BEFORE', 'AFTER']) {
    if (!db.rows('mentoringClassStageSubmission').some((r: any) => r.sessionId === sessionId && r.stage === stage)) {
      db.seed('mentoringClassStageSubmission', { sessionId, stage, version: 1, checklist: { items: {} }, submittedByUserId: 'mentor-1', submittedAt: new Date() });
    }
  }
  session.mentorActualStartMinute ??= session.startMinute;
  session.mentorActualEndMinute ??= session.endMinute;
}

/** Makes every `verify` on this service start from finished stages. */
export function verifyWithStagesDone(service: any, db: any): void {
  const verify = service.verify.bind(service);
  service.verify = (sessionId: string, ...rest: unknown[]) => {
    finishStages(db, sessionId);
    return verify(sessionId, ...rest);
  };
}
