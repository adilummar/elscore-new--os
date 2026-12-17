import type { MentoringActivationStatus } from '@prisma/client';

export const TOTAL_STAGES = 7;

export interface StageDefinition {
  number: number;
  key: string;
  name: string;
}

export interface ChecklistItemDefinition {
  key: string;
  label: string;
  /** Mandatory items must be resolved before the stage can be verified; advisory ones are warnings only. */
  mandatory: boolean;
  /** Requirement this item belongs to (stage 1 groups its items under the seven approved requirements). */
  group?: string;
  groupLabel?: string;
  /**
   * Handover field keys this item depends on. The item can only be completed (VERIFIED) once each of these fields has
   * a real value; otherwise the Mentor marks it unavailable with a reason. Having a value never completes the item.
   */
  fields?: readonly string[];
  /** A handover field in which the Mentor records why the information is unavailable. A reason there stands in for the missing fields. */
  reasonField?: string;
}

/**
 * Bump when item definitions change; stored on every checklist response row.
 * Version 3 separates the two stages: Stage 1 (Admission Handover) is a single review requirement and Stage 2
 * (Meeting with Parents) holds the detailed verification checklist. Rows written under versions 1 and 2 keep their
 * data and are never deleted. Rows are matched by item key, so an old row whose key is still in the definition keeps
 * counting. The other old Stage 1 rows no longer count and are shown read-only on the Stage 2 page
 * (see LEGACY_STAGE1_ITEMS).
 */
export const CHECKLIST_DEFINITION_VERSION = 3;

export const STAGES: readonly StageDefinition[] = [
  { number: 1, key: 'ADMISSION_HANDOVER', name: 'Admission Handover' },
  { number: 2, key: 'PARENT_MEETING', name: 'Meeting with Parents' },
  { number: 3, key: 'TIMETABLE_CREATION', name: 'Timetable Creation' },
  { number: 4, key: 'GROUP_CREATION', name: 'Group Creation' },
  { number: 5, key: 'INDIVIDUAL_LEARNING_PLAN', name: 'Individual Learning Plan' },
  { number: 6, key: 'CLASS_READINESS', name: 'Class Readiness' },
  { number: 7, key: 'FIRST_CLASS_COMPLETION', name: 'First Class Completion' },
];

const m = (key: string, label: string): ChecklistItemDefinition => ({ key, label, mandatory: true });
/** Mandatory item that belongs to a named requirement group. */
const g = (group: string, groupLabel: string) => (key: string, label: string, fields?: readonly string[], reasonField?: string): ChecklistItemDefinition => ({
  key,
  label,
  mandatory: true,
  group,
  groupLabel,
  ...(fields ? { fields } : {}),
  ...(reasonField ? { reasonField } : {}),
});

// The sixteen requirements are shown as four groups. Item keys do not change, so rows saved earlier keep counting.
const studentParent = g('student_parent_verification', 'Student & Parent Verification');
const academicTutor = g('academic_tutor_requirements', 'Academic & Tutor Requirements');
const expectationsLearning = g('expectations_learning_assessment', 'Expectations & Learning Assessment');
const meetingFollowUp = g('meeting_communication_followup', 'Meeting, Communication & Follow-up');
const a = (key: string, label: string): ChecklistItemDefinition => ({ key, label, mandatory: false });
/** The same item written as advisory: it shows in its group and can be completed, but never blocks the group or the stage. */
const advisory = (make: ReturnType<typeof g>) => (key: string, label: string): ChecklistItemDefinition => ({ ...make(key, label), mandatory: false });

// Stage 3, Timetable Creation: twelve checks in five groups. Item keys do not change, so rows saved earlier keep counting.
const subjectSchedule = g('subject_schedule_configuration', 'Subject & Schedule Configuration');
const tutorParentAvailability = g('tutor_parent_availability', 'Tutor & Parent Availability');
const timetableApproval = g('timetable_validation_approval', 'Timetable Validation & Approval');
const timetableSharing = g('timetable_sharing_confirmation', 'Timetable Sharing & Confirmation');
const reminderSetup = g('daily_schedule_reminder_setup', 'Daily Schedule & Reminder Setup');
// Stage 4, Group Creation
const whatsappSetup = g('whatsapp_group_setup', 'WhatsApp Group Setup');
const introductions = g('introductions_welcome', 'Introductions & Welcome');
const classAccess = g('timetable_class_access', 'Timetable & Class Access');
const classCommunication = g('class_communication_readiness', 'Class Communication & Readiness');
// Stage 5, Individual Learning Plan
const planPrepared = g('plan_prepared', 'Individual learning plan prepared');
const strengthsActions = g('strengths_weaknesses_actions', 'Strengths, weaknesses and improvement actions');
const learningGoals = g('learning_goals', 'Short-term and long-term learning goals');
const tutorAndParent = g('tutor_input_parent_sharing', 'Tutor input and sharing with parent');
// Stage 6, Class Readiness
const scheduleConfirmed = g('class_schedule_confirmed', 'Class Schedule Confirmed');
const remindersSent = g('reminders_sent', 'Reminders Sent');
const academicPrep = g('academic_preparation', 'Academic Preparation Completed');
const readinessConfirmed = g('class_readiness_confirmed', 'Class Readiness Confirmed');

/**
 * Mandatory completion requirements per stage, taken from the approved Mentoring specification.
 * In WP3 these are Mentor-attested checklist items; the dedicated stage modules (parent meeting,
 * timetable engine, group setup, learning plan, class readiness, first class) will add automatic
 * evidence on top of the same items in WP4-WP7.
 */
export const CHECKLIST: Record<number, readonly ChecklistItemDefinition[]> = {
  // Stage 1 is an overview of what Sales handed over. Its only requirement is the Mentor's review of that handover.
  // The key is the one the original Stage 1 used for "missing information identified", so students who already
  // resolved it keep their result without any data change.
  1: [m('missing_info_identified', 'Handover reviewed and missing information identified for the parent meeting')],
  // Stage 2 is the working stage: the Mentor confirms and collects information with the parent. An item with `fields`
  // cannot be completed while that information is missing. The last six items are the approved Stage 2 requirements
  // and keep their keys, so rows saved earlier still count.
  2: [
    studentParent('student_parent_details_verified', 'Student and parent details verified, including Date of Birth', ['student.firstName', 'parent.name']),
    studentParent('parent_relationship_confirmed', 'Parent relationship confirmed', ['parent.relationship']),
    studentParent('contact_information_verified', 'Contact information verified', ['parent.primaryPhone']),
    studentParent('preferred_language_collected', 'Preferred language collected', ['academic.preferredLanguage']),
    academicTutor('tutor_subject_requirements_confirmed', 'Tutor and subject requirements confirmed', ['academic.subjects']),
    academicTutor('academic_requirements_recorded', 'Academic requirements and subject details recorded', ['academic.weakAreas', 'academic.learningRequirements', 'academic.examPreparation']),
    academicTutor('previous_marks_collected', 'Previous academic marks collected, or marked unavailable with a reason', ['academic.previousPerformance'], 'academic.previousPerformanceReason'),
    academicTutor('examination_details_recorded', 'Examination details recorded, or marked pending or unavailable with a reason, including examination dates and syllabus / portions', ['examination.upcoming'], 'examination.upcomingReason'),
    expectationsLearning('parent_expectations_documented', 'Parent expectations and concerns documented', ['parentExpectations']),
    expectationsLearning('student_engagement_discussed', 'Student engagement and learning concerns discussed, including learning difficulties', ['studentEngagement', 'student.learningConcerns']),
    meetingFollowUp('additional_info_collected', 'Additional student information collected'),
    meetingFollowUp('methodology_explained', 'Teaching methodology explained and recorded'),
    meetingFollowUp('meet_and_timetable_instructions', 'Google Meet and timetable instructions communicated'),
    meetingFollowUp('admission_info_updated', 'Missing admission information updated'),
    meetingFollowUp('meeting_notes_followups', 'Meeting notes and follow-up actions recorded'),
    meetingFollowUp('parent_acknowledgement', 'Parent acknowledgement recorded, or authorised exception documented'),
  ],
  3: [
    subjectSchedule('all_subjects_scheduled', 'All enrolled subjects scheduled'),
    subjectSchedule('frequency_verified', 'Subject frequency verified'),
    subjectSchedule('timings_configured', 'Timings configured'),
    tutorParentAvailability('tutor_availability_confirmed', 'Tutor availability confirmed'),
    tutorParentAvailability('parent_convenience_confirmed', 'Parent convenience confirmed'),
    timetableApproval('no_unresolved_conflicts', 'No unresolved conflicts'),
    timetableApproval('mentor_approved_timetable', 'Mentor approval recorded'),
    timetableSharing('timetable_shared', 'Timetable shared with parent'),
    timetableSharing('parent_confirmation', 'Parent confirmation recorded'),
    timetableSharing('tutor_confirmation', 'Tutor confirmation recorded'),
    reminderSetup('daily_visibility_enabled', 'Daily schedule visibility enabled'),
    reminderSetup('reminders_active', 'Reminder configuration active'),
  ],
  // Stages 4, 5 and 6 show a few named requirements, each holding the checks that were already there. Item keys do not change,
  // so rows saved earlier keep counting. A group is complete when all its mandatory checks are. Advisory checks never hold one back.
  4: [
    whatsappSetup('group_created', 'Dedicated WhatsApp group created'),
    whatsappSetup('group_dp', 'Group DP set (academy logo and student ID)'),
    whatsappSetup('members_verified', 'Mentor, tutors and parents added and verified'),
    introductions('welcome_messages', 'Welcome messages and introductions sent'),
    introductions('mentor_intro_voice', 'Mentor introduction voice message shared'),
    classAccess('timetable_receipt', 'Timetable shared and receipt verified'),
    classAccess('meet_link_shared', 'Common Google Meet link shared and verified'),
    classCommunication('class_update_format', 'Class-update format shared and acknowledged by tutors'),
    advisory(classCommunication)('class_start_announcement', 'Class-start announcement sent'),
  ],
  // Stage 5: four requirements. Two checks of the earlier plan are not among them, so they stay on record as advisory.
  5: [
    planPrepared('plan_prepared', 'Individual learning plan prepared'),
    advisory(planPrepared)('priorities_set', 'Subject priorities (high / medium / low) set'),
    strengthsActions('strengths_weaknesses', 'Student strengths, weaknesses and improvement actions recorded'),
    learningGoals('short_term_goals', 'Short-term learning goals defined'),
    learningGoals('long_term_goals', 'Long-term learning goals defined'),
    tutorAndParent('tutor_contributions', 'Tutor input obtained'),
    tutorAndParent('plan_shared_with_parent', 'Learning plan shared with parent'),
    advisory(tutorAndParent)('parent_ack_plan', 'Parent feedback and acknowledgement recorded'),
  ],
  // Stage 6: four requirements.
  6: [
    scheduleConfirmed('schedule_verified', 'Class date, time and subject verified'),
    remindersSent('tutor_reminder', 'Tutor reminder sent'),
    remindersSent('parent_reminder', 'Parent reminder sent with Google Meet link'),
    academicPrep('materials_confirmed', 'Learning materials confirmed'),
    academicPrep('lesson_plan_approved', 'Pre-class lesson plan reviewed and approved'),
    readinessConfirmed('tutor_ready', 'Tutor availability confirmed'),
    readinessConfirmed('meet_link_accessible', 'Google Meet link tested and accessible'),
  ],
  7: [
    m('class_update_verified', 'Class update received and verified'),
    m('activities_shared', 'At least three post-class activities shared'),
    m('tutor_voice_update', 'Tutor voice update received (or approved evidence recorded)'),
    m('mentor_verification', 'Mentor verification complete'),
  ],
};

/**
 * Stage 1 checklist rows written before definition version 3: the seven requirements of version 1 and the 25 items
 * of version 2. They no longer count towards Stage 1, but a Mentor may have saved results, comments and evidence on
 * them, so the Stage 2 page lists them read-only. Nothing is deleted or rewritten.
 */
const V1 = 'Original requirement';
const LEGACY_ROWS: ReadonlyArray<readonly [string, string, string]> = [
  ['student_parent_verified', 'Student and parent details verified', V1],
  ['tutor_subject_confirmed', 'Tutor and subject information confirmed', V1],
  ['weekly_timetable_verified', 'Weekly timetable verified', V1],
  ['academic_requirements_recorded', 'Academic requirements recorded', V1],
  ['previous_marks', 'Previous marks collected or marked unavailable', V1],
  ['examination_details', 'Examination details recorded or marked pending', V1],
  ['parent_expectations', 'Parent expectations and concerns documented', V1],
  ['student_details_checked', 'Student details checked', 'Student and parent details verified'],
  ['parent_details_checked', 'Parent / guardian details checked', 'Student and parent details verified'],
  ['contact_details_verified', 'Contact details verified', 'Student and parent details verified'],
  ['parent_relationship_recorded', 'Parent relationship recorded', 'Student and parent details verified'],
  ['tutor_assignment_confirmed', 'Tutor assignment confirmed', 'Tutor and subject information confirmed'],
  ['subject_requirements_confirmed', 'Subject requirements confirmed', 'Tutor and subject information confirmed'],
  ['curriculum_grade_confirmed', 'Curriculum and grade confirmed', 'Tutor and subject information confirmed'],
  ['academic_expectations_reviewed', 'Academic expectations reviewed', 'Tutor and subject information confirmed'],
  ['preferred_days_collected', 'Preferred days collected', 'Weekly timetable verified'],
  ['preferred_time_slots_collected', 'Preferred time slots collected', 'Weekly timetable verified'],
  ['tutor_availability_checked', 'Tutor availability checked', 'Weekly timetable verified'],
  ['timetable_confirmed', 'Timetable confirmed', 'Weekly timetable verified'],
  ['learning_requirements_reviewed', 'Learning requirements reviewed', 'Academic requirements recorded'],
  ['subject_academic_needs_recorded', 'Subject-wise academic needs recorded', 'Academic requirements recorded'],
  ['learning_concerns_documented', 'Learning difficulties or concerns documented', 'Academic requirements recorded'],
  ['curriculum_syllabus_reviewed', 'Curriculum and syllabus requirements reviewed', 'Academic requirements recorded'],
  ['previous_marks_requested', 'Previous marks requested', 'Previous marks collected or marked unavailable'],
  ['previous_marks_collected', 'Marks collected, or marked unavailable with a reason', 'Previous marks collected or marked unavailable'],
  ['exam_dates_collected', 'Upcoming examination dates collected', 'Examination details recorded or marked pending'],
  ['exam_syllabus_collected', 'Syllabus / portions collected', 'Examination details recorded or marked pending'],
  ['exam_preparation_recorded', 'Examination preparation requirements recorded', 'Examination details recorded or marked pending'],
  ['parent_expectations_recorded', 'Parent expectations recorded', 'Parent expectations and concerns documented'],
  ['parent_concerns_recorded', 'Parent concerns recorded', 'Parent expectations and concerns documented'],
  ['student_engagement_recorded', 'Student engagement information recorded', 'Parent expectations and concerns documented'],
  ['follow_up_identified', 'Follow-up requirements identified', 'Parent expectations and concerns documented'],
];
export const LEGACY_STAGE1_ITEMS: Readonly<Record<string, { label: string; group: string }>> = Object.fromEntries(
  LEGACY_ROWS.map(([key, label, group]) => [key, { label, group }]),
);

export function getStageDefinition(stageNumber: number): StageDefinition | undefined {
  return STAGES.find((s) => s.number === stageNumber);
}

export function getChecklistDefinition(stageNumber: number): readonly ChecklistItemDefinition[] {
  return CHECKLIST[stageNumber] ?? [];
}

/** Activation statuses that count against a Mentor's workload. */
export const CLOSED_ACTIVATION_STATUSES: readonly MentoringActivationStatus[] = ['ACTIVATED', 'STUDENT_PAUSED', 'STUDENT_STOPPED', 'CANCELLED'];

export const MENTOR_ROLE_CODE = 'MENTOR';
export const MENTORING_HEAD_ROLE_CODE = 'MENTORING_HEAD';
export const DEMO_COUNSELOR_ROLE_CODE = 'DEMO_COUNSELOR';

export const ADVISORY_LOCK_ALLOCATION = 'mentoring_allocation';
