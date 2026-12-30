import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BillSourceDepartment, ContactOutcome, Currency } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const HOURS = /^\d{1,5}(\.\d{1,2})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export class ClassStatementQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'First day; left out means from the first class' })
  @IsOptional()
  @Matches(DAY, { message: 'from must look like 2026-12-01' })
  from?: string;
  @ApiPropertyOptional({ example: '2026-12-31', description: 'Last day; left out means today' })
  @IsOptional()
  @Matches(DAY, { message: 'to must look like 2026-12-31' })
  to?: string;
}

export class ListReceivablesQueryDto {
  @ApiPropertyOptional({ enum: ['BILLED', 'UNBILLED', 'PART_PAID'], description: 'PART_PAID: bills the parent paid only a part of' })
  @IsOptional()
  @IsIn(['BILLED', 'UNBILLED', 'PART_PAID'])
  kind?: 'BILLED' | 'UNBILLED' | 'PART_PAID';
  @ApiPropertyOptional({ enum: ['UNPAID', 'PARTIALLY_PAID', 'OVERDUE'] }) @IsOptional() @IsString() status?: 'UNPAID' | 'PARTIALLY_PAID' | 'OVERDUE';
  @ApiPropertyOptional({ enum: BillSourceDepartment }) @IsOptional() @IsEnum(BillSourceDepartment) department?: BillSourceDepartment;
  @ApiPropertyOptional({ description: "A user id, 'me' or 'unassigned'" }) @IsOptional() @IsString() assignedTo?: string;
  @ApiPropertyOptional({ description: 'Student name, student number, parent name or bill number' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional({ example: '2026-12', description: 'Bills for this billing month (leaves out unbilled amounts)' })
  @IsOptional()
  @Matches(MONTH, { message: 'billingMonth must look like 2026-12' })
  billingMonth?: string;
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Bills due on or after this day (leaves out unbilled amounts)' })
  @IsOptional()
  @Matches(DAY, { message: 'dueFrom must look like 2026-12-01' })
  dueFrom?: string;
  @ApiPropertyOptional({ example: '2026-12-31', description: 'Bills due on or before this day (leaves out unbilled amounts)' })
  @IsOptional()
  @Matches(DAY, { message: 'dueTo must look like 2026-12-31' })
  dueTo?: string;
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

export class NoBillNeededDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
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

export const BILL_PAYMENT_FILTERS = ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'OVERDUE'] as const;
export const ADDITIONAL_BILL_FILTERS = ['NOT_REQUIRED', 'BILL_MISSING', 'BILL_CREATED', 'EXCEPTION_APPROVED'] as const;

export class ListStudentAccountsQueryDto {
  @ApiPropertyOptional({ description: 'Student name, student number or parent name' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional({ enum: ['POSITIVE', 'ZERO', 'NEGATIVE'] }) @IsOptional() @IsIn(['POSITIVE', 'ZERO', 'NEGATIVE']) hours?: 'POSITIVE' | 'ZERO' | 'NEGATIVE';
  @ApiPropertyOptional({ enum: ADDITIONAL_BILL_FILTERS }) @IsOptional() @IsIn(ADDITIONAL_BILL_FILTERS) additionalBill?: (typeof ADDITIONAL_BILL_FILTERS)[number];
  @ApiPropertyOptional({ description: 'Students with a bill for this course or subject (product name)' }) @IsOptional() @IsString() @MaxLength(200) course?: string;
  @ApiPropertyOptional({ enum: BILL_PAYMENT_FILTERS, description: 'Students with a bill in this payment status' })
  @IsOptional()
  @IsIn(BILL_PAYMENT_FILTERS)
  paymentStatus?: (typeof BILL_PAYMENT_FILTERS)[number];
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Students with a bill in this billing period: its billing month, or its bill date when it has none' })
  @IsOptional()
  @Matches(DAY, { message: 'periodFrom must look like 2026-12-01' })
  periodFrom?: string;
  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(DAY, { message: 'periodTo must look like 2026-12-31' })
  periodTo?: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class CreateHourExceptionDto {
  @ApiProperty({ example: '2' }) @Matches(HOURS, { message: 'hours must be a number with at most 2 decimals' }) hours: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}
