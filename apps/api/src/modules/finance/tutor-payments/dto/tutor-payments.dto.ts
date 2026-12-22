import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;

export class PrepareTutorPaymentsDto {
  @ApiProperty({ example: '2026-11', description: 'The month to prepare. Verified classes not yet on a statement up to the end of it are included.' })
  @Matches(PERIOD, { message: 'period must look like 2026-11' }) period: string;
  @ApiPropertyOptional({ description: 'Only this tutor (user id). Omit for every tutor.' }) @IsOptional() @IsString() tutorUserId?: string;
}

export class PreparePreviewDto {
  @ApiProperty({ example: '2026-11' }) @Matches(PERIOD, { message: 'period must look like 2026-11' }) period: string;
}

export class AdjustStatementDto {
  @ApiProperty({ example: '-50.00', description: 'Plus or minus. 0 removes an adjustment.' })
  @Matches(/^-?\d{1,10}(\.\d{1,2})?$/, { message: 'amount must be an amount with at most 2 decimals' }) amount: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(300) note: string;
}

export class StatementNoteDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) note: string;
}

export const STATEMENT_PAYMENT_FILTERS = ['UNPAID', 'PARTIALLY_PAID', 'PAID'] as const;

/** Narrows which statements count, shared by the list and the totals. */
export class StatementScopeQuery {
  @ApiPropertyOptional({ example: '2026-11' }) @IsOptional() @Matches(PERIOD, { message: 'period must look like 2026-11' }) period?: string;
  @ApiPropertyOptional({ example: '2026-09', description: 'First payment period (month) to include' })
  @IsOptional()
  @Matches(PERIOD, { message: 'periodFrom must look like 2026-09' })
  periodFrom?: string;
  @ApiPropertyOptional({ example: '2026-11', description: 'Last payment period (month) to include' })
  @IsOptional()
  @Matches(PERIOD, { message: 'periodTo must look like 2026-11' })
  periodTo?: string;
  @ApiPropertyOptional({ description: 'Tutor name, email or tutor ID (employee number)' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional({ description: "The tutor's department (department id)" }) @IsOptional() @IsUUID() department?: string;
}

export class ListStatementsQuery extends StatementScopeQuery {
  @ApiPropertyOptional({ enum: ['PENDING_REVIEW', 'RETURNED', 'FINALIZED', 'CANCELLED'] })
  @IsOptional()
  @IsIn(['PENDING_REVIEW', 'RETURNED', 'FINALIZED', 'CANCELLED'])
  status?: 'PENDING_REVIEW' | 'RETURNED' | 'FINALIZED' | 'CANCELLED';
  @ApiPropertyOptional({ enum: STATEMENT_PAYMENT_FILTERS, description: 'Finalized statements by how much has been paid' })
  @IsOptional()
  @IsIn(STATEMENT_PAYMENT_FILTERS)
  paymentStatus?: (typeof STATEMENT_PAYMENT_FILTERS)[number];
  @ApiPropertyOptional({ description: 'Statements with a class in this subject' }) @IsOptional() @IsString() @MaxLength(120) subject?: string;
  @ApiPropertyOptional({ description: 'Statements with a class in this grade' }) @IsOptional() @IsString() @MaxLength(120) grade?: string;
  @ApiPropertyOptional({
    enum: ['ELIGIBLE', 'NOT_ELIGIBLE', 'UNDER_REVIEW'],
    description: 'Statements with at least one eligible / not eligible / under review class. Under review: held only until Tutor HR fixes the rate.',
  })
  @IsOptional()
  @IsIn(['ELIGIBLE', 'NOT_ELIGIBLE', 'UNDER_REVIEW'])
  eligibility?: 'ELIGIBLE' | 'NOT_ELIGIBLE' | 'UNDER_REVIEW';
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}
