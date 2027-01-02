import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';

import { CurrentUser, RequestUser } from '../../common/auth/decorators/current-user.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import { MentoringAccessService } from './mentoring-access.service';
import { MentoringLearningPlanService } from './mentoring-learning-plan.service';
import { MentoringStudentStatusService } from './mentoring-student-status.service';
import { MentoringTimetableService } from './mentoring-timetable.service';
import { MentoringTutorService } from './mentoring-tutor.service';
import { MentoringWorkflowService } from './mentoring-workflow.service';
import {
  ApprovalDecisionDto,
  AssignTutorDto,
  MeetLinkDto,
  BlockDto,
  CancelDto,
  ExceptionDto,
  PauseDto,
  RemoveTutorDto,
  ResumeDto,
  SaveSubjectPlanDto,
  SetSectionVerificationDto,
  StudentListQueryDto,
  StudentStatusDto,
  TimetableQueryDto,
  UpdateChecklistItemDto,
  UpdateHandoverFieldDto,
  UpdateProfileDto,
} from './mentoring.dto';

/**
 * Student workflow. Read endpoints are scoped in the database query (department-wide for the Head/CEO,
 * own students for a Mentor, students with an assigned task for a Counselor). Mutations are gated by
 * route permission AND by assignment checks in the service.
 */
@UseGuards(RbacGuard)
@Controller('mentoring/students')
export class MentoringWorkflowController {
  constructor(
    private readonly workflow: MentoringWorkflowService,
    private readonly access: MentoringAccessService,
    private readonly tutors: MentoringTutorService,
    private readonly timetables: MentoringTimetableService,
    private readonly learningPlans: MentoringLearningPlanService,
    private readonly studentStatuses: MentoringStudentStatusService,
  ) {}

  @Get()
  async list(@Query() query: StudentListQueryDto, @CurrentUser() user: RequestUser) {
    return this.workflow.list(await this.access.scopeFor(user.id), query);
  }

  @Get(':activationId')
  async workspace(@Param('activationId') id: string, @CurrentUser() user: RequestUser) {
    return this.workflow.getWorkspace(id, await this.access.scopeFor(user.id));
  }

  /** The student's timetable for a range of dates, from the saved schedule and tutor assignments. Read only. */
  @Get(':activationId/timetable')
  async timetable(@Param('activationId') id: string, @Query() query: TimetableQueryDto, @CurrentUser() user: RequestUser) {
    return this.timetables.timetable(id, query, await this.access.scopeFor(user.id));
  }

  /** The Individual Learning Plan: a plan for every subject, ending on the monthly review meeting date. */
  @Get(':activationId/learning-plan')
  async learningPlan(@Param('activationId') id: string, @CurrentUser() user: RequestUser) {
    return this.learningPlans.get(id, await this.access.scopeFor(user.id));
  }

  @Put(':activationId/learning-plan/subjects/:subjectId')
  @RequirePermissions('mentoring.stage.work')
  saveSubjectPlan(@Param('activationId') id: string, @Param('subjectId') subjectId: string, @Body() dto: SaveSubjectPlanDto, @CurrentUser() user: RequestUser) {
    return this.learningPlans.saveSubject(id, subjectId, dto, user.id);
  }

  @Post(':activationId/learning-plan/ready')
  @RequirePermissions('mentoring.stage.work')
  markLearningPlanReady(@Param('activationId') id: string, @CurrentUser() user: RequestUser) {
    return this.learningPlans.markReady(id, user.id);
  }

  @Post(':activationId/learning-plan/approve')
  @RequirePermissions('mentoring.stage.work')
  approveLearningPlan(@Param('activationId') id: string, @CurrentUser() user: RequestUser) {
    return this.learningPlans.approve(id, user.id);
  }

  /** The student's demos with what each report says about the student. */
  @Get(':activationId/demos')
  async demos(@Param('activationId') id: string, @CurrentUser() user: RequestUser) {
    return this.workflow.demos(id, await this.access.scopeFor(user.id));
  }

  @Get(':activationId/events')
  async events(@Param('activationId') id: string, @CurrentUser() user: RequestUser) {
    return this.workflow.events(id, await this.access.scopeFor(user.id));
  }

  /** Fill in or correct one admission-handover field (assigned Mentor). The Sales data is never overwritten. */
  @Put(':activationId/handover/fields/:fieldKey')
  @RequirePermissions() // The service decides: the assigned Mentor (stage work); the Mentoring Head only for the subject schedule.
  async updateHandoverField(
    @Param('activationId') id: string,
    @Param('fieldKey') fieldKey: string,
    @Body() dto: UpdateHandoverFieldDto,
    @CurrentUser() user: RequestUser,
  ) {
    const scope = await this.access.scopeFor(user.id);
    return this.workflow.updateHandoverField(id, fieldKey, dto.value, user.id, dto.basedOn, scope.perms);
  }

  /**
   * Edit the student and parent profile of an activated student (assigned Mentor). Only the profile fields are accepted, all in one transaction,
   * each recorded with its old and new value. The activation, its stages and every operational record are untouched.
   */
  @Patch(':activationId/profile')
  @RequirePermissions('mentoring.stage.work')
  updateProfile(@Param('activationId') id: string, @Body() dto: UpdateProfileDto, @CurrentUser() user: RequestUser) {
    return this.workflow.updateStudentProfile(id, dto, user.id);
  }

  /** Add a subject the parent asked for (assigned Mentor). Its hours count toward the Mentor's monthly capacity; the Mentor cannot approve going over it. */
  @Post(':activationId/subjects')
  @RequirePermissions() // The service decides: the assigned Mentor (stage work) or the Mentoring Head.
  async addSubject(@Param('activationId') id: string, @Body() dto: { subjectId?: unknown; monthlyHours?: unknown; hoursPeriod?: unknown; overCapacityReason?: unknown }, @CurrentUser() user: RequestUser) {
    const scope = await this.access.scopeFor(user.id);
    return this.workflow.addSubject(id, user.id, dto ?? {}, scope.perms);
  }

  /** Remove a subject the student no longer takes, with a reason (assigned Mentor or Mentoring Head). Its history is kept. */
  @Post(':activationId/subjects/:subjectId/remove')
  @RequirePermissions() // The service decides: the assigned Mentor (stage work) or the Mentoring Head.
  async removeSubject(@Param('activationId') id: string, @Param('subjectId') subjectId: string, @Body() dto: { reason?: unknown }, @CurrentUser() user: RequestUser) {
    const scope = await this.access.scopeFor(user.id);
    return this.workflow.removeSubject(id, subjectId, user.id, dto ?? {}, scope.perms);
  }

  /** Verify one of the four activation sections, or withdraw the verification (assigned Mentor). One action per section. */
  @Put(':activationId/verification/sections/:sectionId')
  @RequirePermissions('mentoring.stage.work')
  setSectionVerification(
    @Param('activationId') id: string,
    @Param('sectionId') sectionId: string,
    @Body() dto: SetSectionVerificationDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.workflow.setSectionVerification(id, sectionId, dto, user.id);
  }

  /**
   * The tutors who teach one subject, ranked against the saved schedule, with the reason for every session that does not
   * fit. Assigned Mentor only. Nothing here is a decision: assigning checks everything again.
   */
  @Get(':activationId/schedule/subjects/:subjectId/tutors')
  @RequirePermissions() // The service decides: the assigned Mentor (stage work) or the Mentoring Head.
  async tutorCandidates(@Param('activationId') id: string, @Param('subjectId') subjectId: string, @CurrentUser() user: RequestUser) {
    const scope = await this.access.scopeFor(user.id);
    return this.tutors.candidates(id, subjectId, user.id, scope.perms.has('tutor.profile.manage'), scope.perms);
  }

  /** The same ranked list for a schedule that is still being edited. Nothing is saved or assigned. */
  @Post(':activationId/schedule/subjects/:subjectId/tutors/preview')
  @RequirePermissions()
  async tutorPreview(@Param('activationId') id: string, @Param('subjectId') subjectId: string, @Body() body: { subject?: unknown }, @CurrentUser() user: RequestUser) {
    const scope = await this.access.scopeFor(user.id);
    return this.tutors.candidates(id, subjectId, user.id, scope.perms.has('tutor.profile.manage'), scope.perms, body?.subject ?? null);
  }

  /** Choose the tutor for a subject (assigned Mentor). Refused unless the tutor is free for every session. */
  @Put(':activationId/schedule/subjects/:subjectId/tutor')
  @RequirePermissions() // The service decides: the assigned Mentor (stage work) or the Mentoring Head.
  async assignTutor(@Param('activationId') id: string, @Param('subjectId') subjectId: string, @Body() dto: AssignTutorDto, @CurrentUser() user: RequestUser) {
    const scope = await this.access.scopeFor(user.id);
    return this.tutors.assign(id, subjectId, dto.tutorProfileId, user.id, scope.perms);
  }

  /** Save the student's Google Meet link (assigned Mentor). Class pages and reminders of every subject read it from here. */
  @Put(':activationId/meet-link')
  @RequirePermissions('mentoring.stage.work')
  setMeetLink(@Param('activationId') id: string, @Body() dto: MeetLinkDto, @CurrentUser() user: RequestUser) {
    return this.tutors.setMeetLink(id, dto, user.id);
  }

  /** Remove the tutor from a subject (assigned Mentor). The assignment stays in the history. */
  @Post(':activationId/schedule/subjects/:subjectId/tutor/remove')
  @RequirePermissions() // The service decides: the assigned Mentor (stage work) or the Mentoring Head.
  async removeTutor(@Param('activationId') id: string, @Param('subjectId') subjectId: string, @Body() dto: RemoveTutorDto, @CurrentUser() user: RequestUser) {
    const scope = await this.access.scopeFor(user.id);
    return this.tutors.unassign(id, subjectId, dto.reason ?? null, user.id, scope.perms);
  }

  @Post(':activationId/stages/:stage/start')
  @RequirePermissions('mentoring.stage.work')
  startStage(@Param('activationId') id: string, @Param('stage', ParseIntPipe) stage: number, @CurrentUser() user: RequestUser) {
    return this.workflow.startStage(id, stage, user.id);
  }

  @Patch(':activationId/stages/:stage/items/:itemKey')
  @RequirePermissions('mentoring.stage.work')
  updateItem(
    @Param('activationId') id: string,
    @Param('stage', ParseIntPipe) stage: number,
    @Param('itemKey') itemKey: string,
    @Body() dto: UpdateChecklistItemDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.workflow.updateChecklistItem(id, stage, itemKey, dto, user.id);
  }

  @Post(':activationId/stages/:stage/verify')
  @RequirePermissions('mentoring.stage.verify')
  verifyStage(@Param('activationId') id: string, @Param('stage', ParseIntPipe) stage: number, @CurrentUser() user: RequestUser) {
    return this.workflow.verifyStage(id, stage, user.id);
  }

  @Post(':activationId/stages/:stage/exceptions/:itemKey')
  @RequirePermissions('mentoring.exception.authorize')
  authorizeException(
    @Param('activationId') id: string,
    @Param('stage', ParseIntPipe) stage: number,
    @Param('itemKey') itemKey: string,
    @Body() dto: ExceptionDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.workflow.authorizeException(id, stage, itemKey, dto.reason, user.id);
  }

  /** Whether the student is Active, Paused or Stopped, with every earlier pause and its reason. */
  @Get(':activationId/student-status')
  async studentStatus(@Param('activationId') id: string, @CurrentUser() user: RequestUser) {
    return this.studentStatuses.view(id, await this.access.scopeFor(user.id));
  }

  /** Pause, stop or restart the student, with the reason (assigned Mentor or Mentoring Head). */
  @Post(':activationId/student-status')
  @RequirePermissions('mentoring.workflow.pause')
  async changeStudentStatus(@Param('activationId') id: string, @Body() dto: StudentStatusDto, @CurrentUser() user: RequestUser) {
    return this.studentStatuses.change(id, dto, await this.access.scopeFor(user.id));
  }

  @Post(':activationId/pause')
  @RequirePermissions('mentoring.workflow.pause')
  async pause(@Param('activationId') id: string, @Body() dto: PauseDto, @CurrentUser() user: RequestUser) {
    return this.workflow.pause(id, dto, await this.access.scopeFor(user.id));
  }

  @Post(':activationId/block')
  @RequirePermissions('mentoring.workflow.pause')
  async block(@Param('activationId') id: string, @Body() dto: BlockDto, @CurrentUser() user: RequestUser) {
    return this.workflow.block(id, dto, await this.access.scopeFor(user.id));
  }

  @Post(':activationId/resume')
  @RequirePermissions('mentoring.workflow.pause')
  async resume(@Param('activationId') id: string, @Body() dto: ResumeDto, @CurrentUser() user: RequestUser) {
    return this.workflow.resume(id, dto.resolution, await this.access.scopeFor(user.id));
  }

  @Post(':activationId/approval')
  @RequirePermissions('mentoring.approval.final')
  decideApproval(@Param('activationId') id: string, @Body() dto: ApprovalDecisionDto, @CurrentUser() user: RequestUser) {
    return this.workflow.decideApproval(id, dto, user.id);
  }

  @Post(':activationId/cancel')
  @RequirePermissions('mentoring.activation.cancel')
  cancel(@Param('activationId') id: string, @Body() dto: CancelDto, @CurrentUser() user: RequestUser) {
    return this.workflow.cancel(id, dto.reason, user.id);
  }
}
