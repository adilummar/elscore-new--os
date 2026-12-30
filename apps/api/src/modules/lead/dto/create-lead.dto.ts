import { LeadSource } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsArray, IsDate, IsEmail, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, ValidateNested, IsBoolean } from 'class-validator';

import { IsCompletePhone } from '../lead-phone';

export class NestedRequirementDto {
  @IsUUID()
  @IsNotEmpty()
  subjectId!: string;

  @IsUUID()
  @IsNotEmpty()
  curriculumId!: string;

  @IsUUID()
  @IsNotEmpty()
  gradeId!: string;

  @IsString()
  @IsOptional()
  syllabus?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}

export class NestedStudentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName!: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  lastName?: string;

  @Type(() => Date)
  @IsDate()
  @IsOptional()
  dateOfBirth?: Date;

  @IsString()
  @IsOptional()
  gender?: string;

  @IsString()
  @IsOptional()
  schoolName?: string;

  @IsString()
  @IsOptional()
  cityLocation?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  curriculumId?: string;

  @IsString()
  @IsOptional()
  gradeId?: string;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => NestedRequirementDto)
  requirements?: NestedRequirementDto[];
}

export class CreateLeadDto {
  @IsString()
  @IsOptional()
  @MaxLength(100)
  firstName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  lastName?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @IsCompletePhone()
  primaryPhone!: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  @IsCompletePhone()
  altPhone1?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  @IsCompletePhone()
  altPhone2?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  @IsCompletePhone()
  whatsappNumber?: string;

  /** The parent's email. An empty box clears it. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsEmail({}, { message: 'Enter a valid email address' })
  @IsOptional()
  @MaxLength(254)
  email?: string | null;

  @IsEnum(LeadSource)
  @IsNotEmpty()
  source!: LeadSource;

  // Manual Marketing / Attribution support
  @IsString()
  @IsOptional()
  @MaxLength(100)
  channel?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  campaign?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  externalCampaignId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  externalLeadId?: string;

  @IsArray()
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => NestedStudentDto)
  students?: NestedStudentDto[];

  @Type(() => Date)
  @IsDate()
  @IsOptional()
  receivedAt?: Date;

  @IsBoolean()
  @IsOptional()
  continueAnyway?: boolean;
}
