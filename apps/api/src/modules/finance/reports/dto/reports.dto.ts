import { ApiPropertyOptional } from '@nestjs/swagger';
import { Currency, ExpenseCategory, ExpenseSource } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

export class ReportQueryDto {
  @ApiPropertyOptional({ description: 'First day, YYYY-MM-DD. Defaults to the first day of the month 5 months ago.' }) @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional({ description: 'Last day, YYYY-MM-DD. Defaults to today.' }) @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ enum: ['SALES', 'ACADEMICS', 'MARKETING', 'HR', 'ADMINISTRATION'], description: 'Narrow expenses and bills to one department' })
  @IsOptional()
  @IsIn(['SALES', 'ACADEMICS', 'MARKETING', 'HR', 'ADMINISTRATION'])
  department?: string;
  @ApiPropertyOptional({ enum: Currency, description: 'Show one consolidated figure in this currency' }) @IsOptional() @IsEnum(Currency) reportingCurrency?: Currency;
  @ApiPropertyOptional({ description: 'Narrow money received, money paid out, account balances and ledger corrections to one cash or bank account' })
  @IsOptional()
  @IsUUID()
  accountId?: string;
  @ApiPropertyOptional({ enum: Currency, description: 'Only records in this currency' }) @IsOptional() @IsEnum(Currency) currency?: Currency;
  @ApiPropertyOptional({ enum: ExpenseCategory, description: 'Narrow expenses to one category' }) @IsOptional() @IsEnum(ExpenseCategory) category?: ExpenseCategory;
  @ApiPropertyOptional({ enum: ExpenseSource, description: 'Narrow expenses to the module that raised them' }) @IsOptional() @IsEnum(ExpenseSource) source?: ExpenseSource;
}

export const RECORD_KINDS = [
  'income',
  'expenses',
  'cash-out',
  'billed',
  'receivables',
  'refunds',
  'adjustments',
  'pending-expenses',
  'pending-collections',
  'exception',
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export const EXCEPTION_CHECKS = [
  'missing-rate',
  'stale-submissions',
  'unreconciled-accounts',
  'reconciliation-differences',
  'bills-without-department',
  'overpaid-bills',
  'expenses-without-evidence',
  'payments-without-reference',
  'old-unpaid-expenses',
] as const;
export type ExceptionCheck = (typeof EXCEPTION_CHECKS)[number];

export class DrilldownQueryDto extends ReportQueryDto {
  @ApiPropertyOptional({ enum: RECORD_KINDS }) @IsOptional() @IsIn(RECORD_KINDS) kind?: RecordKind;
  @ApiPropertyOptional({ enum: ['UNPAID', 'PARTIALLY_PAID', 'OVERDUE'], description: 'Receivables only: which open bills' })
  @IsOptional()
  @IsIn(['UNPAID', 'PARTIALLY_PAID', 'OVERDUE'])
  status?: 'UNPAID' | 'PARTIALLY_PAID' | 'OVERDUE';
  @ApiPropertyOptional({ enum: EXCEPTION_CHECKS, description: 'With kind=exception: which check' }) @IsOptional() @IsIn(EXCEPTION_CHECKS) check?: ExceptionCheck;
  @ApiPropertyOptional({ default: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

export class TransactionsQueryDto extends ReportQueryDto {
  @ApiPropertyOptional({ enum: ['revenue', 'collections', 'expenses', 'refunds', 'tutor-payments', 'payroll', 'other-payments'] })
  @IsOptional()
  @IsIn(['revenue', 'collections', 'expenses', 'refunds', 'tutor-payments', 'payroll', 'other-payments'])
  type?: 'revenue' | 'collections' | 'expenses' | 'refunds' | 'tutor-payments' | 'payroll' | 'other-payments';
  @ApiPropertyOptional({ enum: ['PENDING_VERIFICATION', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'REJECTED', 'CANCELLED', 'OVERDUE'] })
  @IsOptional()
  @IsIn(['PENDING_VERIFICATION', 'PENDING_APPROVAL', 'APPROVED', 'PAID', 'REJECTED', 'CANCELLED', 'OVERDUE'])
  status?: 'PENDING_VERIFICATION' | 'PENDING_APPROVAL' | 'APPROVED' | 'PAID' | 'REJECTED' | 'CANCELLED' | 'OVERDUE';
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}
