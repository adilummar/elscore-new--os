import { HoursPeriod } from '@prisma/client';
import { IsOptional, IsString, IsUUID, IsNumber, IsEnum } from 'class-validator';

export class UpdateRequirementDto {
  @IsUUID() @IsOptional() subjectId?: string;
  @IsUUID() @IsOptional() curriculumId?: string;
  @IsUUID() @IsOptional() gradeId?: string;
  @IsNumber() @IsOptional() monthlyHours?: number;
  @IsEnum(HoursPeriod) @IsOptional() hoursPeriod?: HoursPeriod;
  @IsString() @IsOptional() syllabus?: string;
  @IsString() @IsOptional() notes?: string;
}
