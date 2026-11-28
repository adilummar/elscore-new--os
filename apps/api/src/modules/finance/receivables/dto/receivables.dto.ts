import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BillSourceDepartment, ContactOutcome, Currency } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const HOURS = /^\d{1,5}(\.\d{1,2})?$/;

export class ListReceivablesQueryDto {
  @ApiPropertyOptional({ enum: ['BILLED', 'UNBILLED'] }) @IsOptional() @IsString() kind?: 'BILLED' | 'UNBILLED';
  @ApiPropertyOptional({ enum: ['UNPAID', 'PARTIALLY_PAID', 'OVERDUE'] }) @IsOptional() @IsString() status?: 'UNPAID' | 'PARTIALLY_PAID' | 'OVERDUE';
  @ApiPropertyOptional({ enum: BillSourceDepartment }) @IsOptional() @IsEnum(BillSourceDepartment) department?: BillSourceDepartment;
  @ApiPropertyOptional({ description: "A user id, 'me' or 'unassigned'" }) @IsOptional() @IsString() assignedTo?: string;
  @ApiPropertyOptional({ description: 'Student name, student number or bill number' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class CreateUnbilledDto {
  @ApiProperty() @IsString() @IsNotEmpty() studentId: string;
  @ApiProperty({ example: '450.00' }) @Matches(MONEY, { message: 'amount must be an amount with at most 2 decimals' }) amount: string;
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency: Currency;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(1000) reason: string;
  @ApiProperty({ enum: BillSourceDepartment }) @IsEnum(BillSourceDepartment) responsibleDepartment: BillSourceDepartment;
  @ApiPropertyOptional({ description: 'Defaults to today' }) @IsOptional() @IsDateString() identifiedAt?: string;
  @ApiPropertyOptional({ description: 'Assign it to someone straight away' }) @IsOptional() @IsString() assignedUserId?: string;
}

export class CloseUnbilledDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
  @ApiPropertyOptional({ description: 'The bill that now covers this amount, if one was created' }) @IsOptional() @IsString() billId?: string;
}

export class AssignDto {
  @ApiPropertyOptional() @IsOptional() @IsString() userId?: string;
  @ApiPropertyOptional({ enum: BillSourceDepartment }) @IsOptional() @IsEnum(BillSourceDepartment) department?: BillSourceDepartment;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class RecordContactDto {
  @ApiProperty({ enum: ContactOutcome }) @IsEnum(ContactOutcome) outcome: ContactOutcome;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @ApiPropertyOptional({ example: '2026-12-05' }) @IsOptional() @IsDateString() nextFollowUpDate?: string;
}

export class AssigneeQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) q?: string;
}

// ── Student accounts ─────────────────────────────────────────────────────────

export class ListStudentAccountsQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional({ enum: ['POSITIVE', 'ZERO', 'NEGATIVE'] }) @IsOptional() @IsString() hours?: 'POSITIVE' | 'ZERO' | 'NEGATIVE';
  @ApiPropertyOptional({ enum: ['BILL_MISSING', 'EXCEPTION_APPROVED'] }) @IsOptional() @IsString() additionalBill?: 'BILL_MISSING' | 'EXCEPTION_APPROVED';
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class CreateHourExceptionDto {
  @ApiProperty({ example: '2' }) @Matches(HOURS, { message: 'hours must be a number with at most 2 decimals' }) hours: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}
