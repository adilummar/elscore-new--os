/**
 * Hiring staff roles: may be assigned demos and, until a Tutor Coordinator role exists, conduct training.
 * Lives in its own file so services can share it without importing each other (an import cycle between
 * hiring-candidate, hiring-follow-up and hiring-demo left HiringCandidateService undefined at DI time).
 */
export const ASSIGNABLE_ROLE_CODES = ['TUTOR_HEAD', 'HR_MANAGER', 'HR_EXECUTIVE'];
