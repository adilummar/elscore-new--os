import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AdvanceStatus, Currency, PayrollItemKind, FinancePayrollRunStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

import { PAYMENT_METHODS, PAYMENT_METHOD_MESSAGE } from '../../payment-methods';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONEY_MESSAGE = 'must be an amount with at most 2 decimals';

export class SetSalaryTermsDto {
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency: Currency;
  @ApiProperty({ example: '8000.00', description: 'Monthly base salary' }) @Matches(MONEY, { message: `baseSalary ${MONEY_MESSAGE}` }) baseSalary: string;
  @ApiPropertyOptional({ example: '1500.00' }) @IsOptional() @Matches(MONEY, { message: `allowances ${MONEY_MESSAGE}` }) allowances?: string;
  @ApiPropertyOptional({ example: '200.00' }) @IsOptional() @Matches(MONEY, { message: `recurringDeductions ${MONEY_MESSAGE}` }) recurringDeductions?: string;
  @ApiProperty({ example: '2026-12-01', description: 'The first payroll month these terms apply to' }) @IsDateString() effectiveFrom: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class ListEmployeesQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) search?: string;
}

export class RequestAdvanceDto {
  @ApiProperty() @IsString() @IsNotEmpty() employeeId: string;
  @ApiProperty({ example: '1000.00' }) @Matches(MONEY, { message: `amount ${MONEY_MESSAGE}` }) amount: string;
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency: Currency;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

export class DecideAdvanceDto {
  @ApiProperty() @IsBoolean() approve: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class PayAdvanceDto {
  @ApiProperty() @IsString() @IsNotEmpty() accountId: string;
  @ApiProperty({ example: '2026-12-03' }) @IsDateString() paidAt: string;
  @ApiPropertyOptional({ example: 'Bank transfer', enum: PAYMENT_METHODS }) @IsOptional() @IsIn(PAYMENT_METHODS, { message: `method ${PAYMENT_METHOD_MESSAGE}` }) method?: string;
  @ApiPropertyOptional({ description: 'Bank or transfer reference' }) @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) idempotencyKey: string;
}

export class ListAdvancesQueryDto {
  @ApiPropertyOptional({ enum: AdvanceStatus }) @IsOptional() @IsEnum(AdvanceStatus) status?: AdvanceStatus;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

export class PreparePayrollDto {
  @ApiProperty({ example: '2026-12' }) @Matches(PERIOD, { message: 'period must look like 2026-12' }) period: string;
}

export class AddItemDto {
  @ApiProperty({ enum: PayrollItemKind }) @IsEnum(PayrollItemKind) kind: PayrollItemKind;
  @ApiProperty({ example: 'Sales incentive' }) @IsString() @IsNotEmpty() @MaxLength(120) label: string;
  @ApiProperty({ example: '300.00' }) @Matches(MONEY, { message: `amount ${MONEY_MESSAGE}` }) amount: string;
}

export class SetRecoveryDto {
  @ApiProperty({ example: '500.00', description: 'How much of the open advance to take back this month' }) @Matches(/^\d{1,12}(\.\d{1,2})?$/, { message: `amount ${MONEY_MESSAGE}` }) amount: string;
}

export class RunNoteDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) note: string;
}

export const PAYROLL_PAYMENT_FILTERS = ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'NOTHING_TO_PAY'] as const;

/** One employee's pay for one month, across runs. */
export class ListPayrollRecordsQueryDto {
  @ApiPropertyOptional({ example: '2026-10', description: 'First payroll month' })
  @IsOptional()
  @Matches(PERIOD, { message: 'periodFrom must look like 2026-10' })
  periodFrom?: string;
  @ApiPropertyOptional({ example: '2026-12', description: 'Last payroll month' })
  @IsOptional()
  @Matches(PERIOD, { message: 'periodTo must look like 2026-12' })
  periodTo?: string;
  @ApiPropertyOptional({ description: 'Employee name or number (EMP-0001)' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional({ description: 'Department id' }) @IsOptional() @IsUUID() department?: string;
  @ApiPropertyOptional({ enum: FinancePayrollRunStatus, description: 'Payroll status (of the run)' }) @IsOptional() @IsEnum(FinancePayrollRunStatus) status?: FinancePayrollRunStatus;
  @ApiPropertyOptional({ enum: PAYROLL_PAYMENT_FILTERS, description: 'Payment status of finalized pay' })
  @IsOptional()
  @IsIn(PAYROLL_PAYMENT_FILTERS)
  paymentStatus?: (typeof PAYROLL_PAYMENT_FILTERS)[number];
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class ListRunsQueryDto {
  @ApiPropertyOptional({ example: '2026-12' }) @IsOptional() @Matches(PERIOD, { message: 'period must look like 2026-12' }) period?: string;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}

export class DecideItemDto {
  @ApiProperty({ description: 'true approves the variable pay; false turns it down and takes it off the pay' }) @IsBoolean() approve: boolean;
  @ApiPropertyOptional({ description: 'Required when turning it down' }) @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
