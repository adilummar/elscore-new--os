import { ArrayUnique, IsString, IsNotEmpty, IsDateString, IsNumber, Matches, MaxLength, Min, Max, IsOptional, IsArray, ValidateNested, MinLength, IsUrl, IsEnum, IsIn, IsBoolean, ValidateIf } from 'class-validator';
import { Type } from 'class-transformer';
import { ParentConfirmationChannel } from '@prisma/client';
import { OmitType, PartialType } from '@nestjs/swagger';

export const CLASS_DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class DemoSessionItemDto {
  @IsNumber()
  @IsOptional()
  sessionOrder?: number;

  @IsString()
  @IsNotEmpty()
  requirementId: string;

  @IsDateString()
  scheduledStart: string;

  @IsDateString()
  @IsOptional()
  scheduledEnd?: string;

  @IsNumber()
  @Min(15)
  @Max(180)
  durationMinutes: number;

  @IsString()
  @IsOptional()
  subjectId?: string;

  @IsString()
  @IsOptional()
  curriculumId?: string;

  @IsString()
  @IsOptional()
  gradeId?: string;
}

export class CreateDemoDto {
  @IsString()
  @IsOptional()
  leadId?: string;

  @IsString()
  @IsNotEmpty()
  studentId: string;

  @IsString()
  @IsOptional()
  requirementId?: string;

  @IsDateString()
  @IsOptional()
  scheduledAt?: string;

  @IsNumber()
  @Min(15)
  @Max(180)
  @IsOptional()
  durationMinutes?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DemoSessionItemDto)
  @IsOptional()
  sessions?: DemoSessionItemDto[];

  @IsString()
  @IsOptional()
  idempotencyKey?: string;

  /** A demo for a subject added after the enrolment. The child already has a class schedule with the Mentor, so none is sent or saved. */
  @IsBoolean()
  @IsOptional()
  enrolledStudent?: boolean;

  /** Regular class start time, HH:mm (24h). Required by validation (typed optional so internal callers compile); saved on the student. */
  @ValidateIf((o: CreateDemoDto) => o.enrolledStudent !== true)
  @Matches(HH_MM, { message: 'classStartTime must be in HH:mm format' })
  classStartTime?: string;

  /** Regular class end time, HH:mm (24h). Required; must be after classStartTime. */
  @ValidateIf((o: CreateDemoDto) => o.enrolledStudent !== true)
  @Matches(HH_MM, { message: 'classEndTime must be in HH:mm format' })
  classEndTime?: string;

  /** Optional class weekdays. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(CLASS_DAYS, { each: true })
  classDays?: string[];

  /** Teaching language. Required; saved on the student. */
  @ValidateIf((o: CreateDemoDto) => o.enrolledStudent !== true)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  teachingLanguage?: string;
}

export class SavePreparationDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(15, { message: 'Preparation notes ("How to take the class") must be at least 15 characters' })
  preparationNotes: string;
}

export class RecordMeetingLinkDto {
  @IsString()
  @IsNotEmpty()
  @IsUrl({}, { message: 'Meeting link must be a valid URL' })
  meetingLink: string;

  @IsString()
  @IsOptional()
  meetingPlatform?: string;

  @IsString()
  @IsOptional()
  sessionId?: string;

  @IsString()
  @IsOptional()
  changeReason?: string;
}

export class ConfirmParentMeetingDto {
  @IsEnum(ParentConfirmationChannel)
  confirmationChannel: ParentConfirmationChannel;

  @IsString()
  @IsOptional()
  confirmationNotes?: string;
}

/** What a parent can say other than yes. */
export const PARENT_REPLIES = ['NO_ANSWER', 'NEW_TIME', 'NOT_COMING'] as const;
export type ParentReply = (typeof PARENT_REPLIES)[number];

export class ParentReplyDto {
  @IsIn(PARENT_REPLIES)
  reply: ParentReply;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  note?: string;
}

export class ReassignCoordinatorDto {
  @IsString()
  @IsNotEmpty()
  coordinatorId: string;

  @IsString()
  @IsNotEmpty()
  reason: string;
}

export class RescheduleDemoDto {
  @IsDateString()
  scheduledAt: string;

  @IsNumber()
  @Min(15)
  @Max(180)
  durationMinutes: number;

  @IsString()
  @IsNotEmpty()
  reason: string;

  @IsString()
  @IsOptional()
  sessionId?: string;
}

export class AssignTutorDto {
  @IsString()
  @IsNotEmpty()
  tutorId: string;

  @IsString()
  @IsOptional()
  sessionId?: string;

  /** Why the tutor is being changed (optional; recorded in the history). */
  @IsString()
  @IsOptional()
  @MaxLength(500)
  reason?: string;
}

export class CompleteDemoDto {
  @IsNumber()
  @Min(1)
  @Max(5)
  rating: number;

  @IsString()
  @IsNotEmpty()
  comments: string;

  // Tutor feedback
  @IsString()
  @IsOptional()
  studentPerformance?: string;

  @IsString()
  @IsOptional()
  strengths?: string;

  @IsString()
  @IsOptional()
  weaknesses?: string;

  @IsString()
  @IsOptional()
  tutorRecommendations?: string;

  /** The coordinator's review of the tutor in this demo (optional, internal; owner decision 2026-12-11). */
  @IsString()
  @IsOptional()
  @MaxLength(4000)
  tutorWentWell?: string;

  @IsString()
  @IsOptional()
  @MaxLength(4000)
  tutorNeedsImprovement?: string;

  @IsNumber()
  @IsOptional()
  tutorRating?: number;

  // Coordinator feedback
  @IsString()
  @IsOptional()
  academicAssessment?: string;

  @IsString()
  @IsOptional()
  @IsIn(['HIGH', 'MEDIUM', 'LOW'])
  engagementLevel?: string;

  @IsString()
  @IsOptional()
  learningBehaviour?: string;

  @IsString()
  @IsOptional()
  coordinatorRemarks?: string;

  // Parent feedback
  @IsString()
  @IsOptional()
  parentFeedback?: string;

  @IsString()
  @IsOptional()
  parentConcerns?: string;

  @IsString()
  @IsOptional()
  @IsIn(['HIGH', 'MEDIUM', 'LOW'])
  parentInterestLevel?: string;

  // Post-demo Academic Roadmap
  @IsString()
  @IsOptional()
  recommendationPlan?: string;

  @IsNumber()
  @IsOptional()
  recommendedClassCount?: number;

  @IsString()
  @IsOptional()
  recommendedFrequency?: string;

  @IsNumber()
  @IsOptional()
  preferredDurationMin?: number;

  @IsString()
  @IsOptional()
  preferredTiming?: string;

  @IsOptional()
  recommendedSubjects?: any;

  @IsString()
  @IsOptional()
  roadmapRemarks?: string;

  // Post-demo Academic Plan
  @IsString()
  @IsOptional()
  learningGoal?: string;

  @IsString()
  @IsOptional()
  targetChapters?: string;

  @IsString()
  @IsOptional()
  studyApproach?: string;

  @IsString()
  @IsOptional()
  milestones?: string;

  // Attendances
  @IsOptional()
  attendances?: {
    parentStatus?: any;
    coordinatorStatus?: any;
    tutorStatus?: any;
  };
}

/**
 * Corrects the report of a completed demo without completing it again. Sales and the Demo team can both do this
 * until the student is handed over to Mentoring (owner decision 2026-12-10). Every field is optional.
 */
export class UpdateDemoReportDto extends OmitType(PartialType(CompleteDemoDto), ['attendances'] as const) {}

export class CancelDemoDto {
  @IsString()
  @IsNotEmpty()
  reason: string;

  @IsString()
  @IsOptional()
  sessionId?: string;
}

export class NoShowDemoDto {
  @IsString()
  @IsNotEmpty()
  reason: string;

  @IsString()
  @IsOptional()
  sessionId?: string;
}

export class EditDemoDto {
  @IsString()
  @IsOptional()
  studentId?: string;

  @IsString()
  @IsOptional()
  requirementId?: string;
}
