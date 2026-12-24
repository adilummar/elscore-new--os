import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Currency, ExpenseCategory, ExpenseDepartment, ExpenseSource, VerificationStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min, IsIn } from 'class-validator';

import { PAYMENT_METHODS, PAYMENT_METHOD_MESSAGE } from '../../payment-methods';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const MONEY_MESSAGE = 'must be an amount with at most 2 decimals';

export class CreateExpenseDto {
  @ApiProperty({ example: '2026-11-25', description: 'The day the expense was incurred' }) @IsDateString() expenseDate: string;
  @ApiProperty({ enum: ExpenseDepartment }) @IsEnum(ExpenseDepartment) department: ExpenseDepartment;
  @ApiProperty({ enum: ExpenseCategory }) @IsEnum(ExpenseCategory) category: ExpenseCategory;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(1000) description: string;
  @ApiPropertyOptional({ description: 'Person or business to be paid' }) @IsOptional() @IsString() @MaxLength(200) payeeName?: string;
  @ApiProperty({ example: '850.00', description: 'Including tax' }) @Matches(MONEY, { message: `amount ${MONEY_MESSAGE}` }) amount: string;
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency: Currency;
  @ApiPropertyOptional({ description: 'Link to the invoice, receipt or ad-spend report' }) @IsOptional() @IsString() @MaxLength(500) evidenceUrl?: string;
  @ApiPropertyOptional({ description: 'The person saw the "looks like the same expense" warning and says it is a different one' }) @IsOptional() @IsBoolean() confirmDuplicate?: boolean;
}

export class UpdateExpenseDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() expenseDate?: string;
  @ApiPropertyOptional({ enum: ExpenseDepartment }) @IsOptional() @IsEnum(ExpenseDepartment) department?: ExpenseDepartment;
  @ApiPropertyOptional({ enum: ExpenseCategory }) @IsOptional() @IsEnum(ExpenseCategory) category?: ExpenseCategory;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(1000) description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) payeeName?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(MONEY, { message: `amount ${MONEY_MESSAGE}` }) amount?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) evidenceUrl?: string;
}

export class ReviewExpenseDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) note: string;
}

export class VerifyExpenseDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class PayExpenseDto {
  @ApiProperty({ description: 'The account the money actually left' }) @IsString() @IsNotEmpty() accountId: string;
  @ApiProperty({ example: '850.00' }) @Matches(MONEY, { message: `amount ${MONEY_MESSAGE}` }) amount: string;
  @ApiProperty({ example: '2026-11-28' }) @IsDateString() paidAt: string;
  @ApiProperty({ example: 'Bank transfer', enum: PAYMENT_METHODS }) @IsIn(PAYMENT_METHODS, { message: `method ${PAYMENT_METHOD_MESSAGE}` }) method: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @ApiProperty({ description: 'Client-generated unique key so a retry never pays twice' }) @IsString() @IsNotEmpty() @MaxLength(120) idempotencyKey: string;
}

export class ReasonDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

export class ListExpensesQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ enum: ExpenseDepartment }) @IsOptional() @IsEnum(ExpenseDepartment) department?: ExpenseDepartment;
  @ApiPropertyOptional({ enum: ExpenseCategory }) @IsOptional() @IsEnum(ExpenseCategory) category?: ExpenseCategory;
  @ApiPropertyOptional({ enum: ExpenseSource }) @IsOptional() @IsEnum(ExpenseSource) source?: ExpenseSource;
  @ApiPropertyOptional({ enum: VerificationStatus }) @IsOptional() @IsEnum(VerificationStatus) verification?: VerificationStatus;
  @ApiPropertyOptional({ enum: ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] }) @IsOptional() @IsString() paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
  @ApiPropertyOptional({ description: 'Payee, description or expense number' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
