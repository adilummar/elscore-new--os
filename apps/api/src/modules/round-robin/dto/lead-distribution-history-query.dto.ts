import { LeadAssignmentType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

export class LeadDistributionHistoryQueryDto {
  /** One India day, YYYY-MM-DD. Left out: every day, newest first. */
  @Matches(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, { message: 'date must be YYYY-MM-DD' })
  @IsOptional()
  date?: string;

  @IsEnum(LeadAssignmentType)
  @IsOptional()
  method?: LeadAssignmentType;

  @IsString()
  @IsOptional()
  counsellorId?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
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
}
