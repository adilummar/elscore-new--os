import { HoursPeriod } from '@prisma/client';
import { IsNotEmpty, IsOptional, IsString, IsUUID, IsNumber, IsEnum } from 'class-validator';

export class CreateRequirementDto {
  @IsUUID()
  @IsNotEmpty()
  subjectId!: string;

  @IsUUID()
  @IsNotEmpty()
  curriculumId!: string;

  @IsUUID()
  @IsNotEmpty()
  gradeId!: string;
  
  @IsNumber()
  @IsOptional()
  monthlyHours?: number;

  /** How the hours were agreed with the parent. monthlyHours is always the four-week amount. */
  @IsEnum(HoursPeriod)
  @IsOptional()
  hoursPeriod?: HoursPeriod;

  @IsString()
  @IsOptional()
  syllabus?: string;

  @IsString()
  @IsOptional()
  notes?: string;
}
