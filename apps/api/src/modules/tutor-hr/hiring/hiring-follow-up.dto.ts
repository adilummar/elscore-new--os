import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export const FOLLOW_UP_VIEWS = ['OVERDUE', 'TODAY', 'UPCOMING', 'DONE'] as const;
export type FollowUpView = (typeof FOLLOW_UP_VIEWS)[number];

export class CreateTutorFollowUpDto {
  @ApiProperty() @IsDateString() scheduledAt!: string;
  /** What the follow-up is for. */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) purpose?: string;
  /** Defaults to the person scheduling it. */
  @ApiPropertyOptional() @IsOptional() @IsUUID() assignedToUserId?: string;
}

export class CompleteTutorFollowUpDto {
  /** What happened. */
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(2000) outcome!: string;
  /** Optional next follow-up, scheduled in the same step. */
  @ApiPropertyOptional() @IsOptional() @IsDateString() nextFollowUpAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) nextPurpose?: string;
}

export class RescheduleTutorFollowUpDto {
  @ApiProperty() @IsDateString() scheduledAt!: string;
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(1000) reason!: string;
  /** Optionally hand the follow-up to someone else at the same time. */
  @ApiPropertyOptional() @IsOptional() @IsUUID() assignedToUserId?: string;
}

export class CancelTutorFollowUpDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(1000) reason!: string;
}

export class ListTutorFollowUpsQueryDto {
  @ApiPropertyOptional({ enum: FOLLOW_UP_VIEWS }) @IsOptional() @IsIn([...FOLLOW_UP_VIEWS]) view?: FollowUpView;
  /** "all" needs tutor_hiring.read-all; everyone else always sees their own. */
  @ApiPropertyOptional({ enum: ['mine', 'all'] }) @IsOptional() @IsIn(['mine', 'all']) scope?: 'mine' | 'all';
}
