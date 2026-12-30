import { LeadSource, LeadStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class LeadQueryDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsEnum(LeadStatus)
  @IsOptional()
  status?: LeadStatus;

  @IsEnum(LeadSource)
  @IsOptional()
  source?: LeadSource;

  @IsString()
  @IsOptional()
  assignedToUserId?: string;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  isArchived?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  isReferral?: boolean;

  @IsBoolean()
  @IsOptional()
  @Type(() => Boolean)
  hasMarketingAttribution?: boolean;

  @IsOptional()
  @IsString()
  classification?: string; // Qualified, Non-Qualified, No Response, Junk

  @IsOptional()
  @IsString()
  followUpState?: string; // SCHEDULED, OVERDUE, NONE

  @Type(() => Number)
  @IsOptional()
  @Min(1)
  @Max(100)
  limit?: number;

  /** Page number for a numbered list; the answer then carries the total. Without it the list pages by cursor. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page?: number;

  @IsString()
  @IsOptional()
  cursor?: string;

  @IsString()
  @IsOptional()
  dateFrom?: string; // ISO date, e.g. 2026-09-01

  @IsString()
  @IsOptional()
  dateTo?: string; // ISO date, e.g. 2026-09-30 (end of day inclusive)
}

