import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BillSourceDepartment, BillType, Currency, FinanceAccountType, InvoiceLineItemType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize, ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { PAYMENT_METHODS, PAYMENT_METHOD_MESSAGE } from '../../payment-methods';

const MONEY = /^\d{1,10}(\.\d{1,2})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HOURS = /^\d{1,6}(\.\d{1,2})?$/;

export class BillLineItemDto {
  @ApiProperty({ enum: InvoiceLineItemType }) @IsEnum(InvoiceLineItemType) type: InvoiceLineItemType;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(200) description: string;
  @ApiProperty({ default: 1 }) @Type(() => Number) @IsInt() @Min(1) @Max(1000) quantity: number;
  @ApiProperty({ example: '1200.00' }) @Matches(MONEY, { message: 'unitAmount must be an amount with at most 2 decimals' }) unitAmount: string;
}

export class CreateBillDto {
  @ApiProperty() @IsString() @IsNotEmpty() studentId: string;
  @ApiProperty({ enum: BillSourceDepartment, description: 'Must be a department you are allowed to bill for' })
  @IsEnum(BillSourceDepartment) department: BillSourceDepartment;
  @ApiProperty({ enum: BillType }) @IsEnum(BillType) billType: BillType;
  @ApiPropertyOptional({ example: '2026-11', description: 'Required for recurring tuition' })
  @IsOptional() @Matches(/^\d{4}-\d{2}(-\d{2})?$/, { message: 'billingMonth must look like 2026-11' }) billingMonth?: string;
  @ApiProperty({ example: 'School tuition' }) @IsString() @IsNotEmpty() @MaxLength(120) productName: string;
  @ApiPropertyOptional({ description: 'Required for recurring tuition; optional for a new sale' })
  @IsOptional() @Matches(HOURS, { message: 'hoursPurchased must be a number with at most 2 decimals' }) hoursPurchased?: string;
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency: Currency;
  @ApiProperty({ example: '2026-12-05' }) @IsDateString() dueDate: string;
  @ApiPropertyOptional({ example: '0.00' })
  @IsOptional() @Matches(MONEY, { message: 'discountAmount must be an amount with at most 2 decimals' }) discountAmount?: string;
  @ApiPropertyOptional({ description: 'Anything Finance or the family should know about this bill' })
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiProperty({ type: [BillLineItemDto] })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BillLineItemDto)
  lineItems: BillLineItemDto[];
  @ApiPropertyOptional({ type: [String], description: 'Unbilled amounts of this student that this bill charges. They leave Receivables, so the money is counted once.' })
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ArrayUnique() @IsString({ each: true }) coversUnbilledIds?: string[];
  @ApiPropertyOptional({ description: 'The person saw the "may be for the same thing" warning and wants the bill anyway' }) @IsOptional() @IsBoolean() confirmDuplicate?: boolean;
}

/** Corrections edit the same bill (same Bill ID); every edit needs a reason and is kept in the history. */
export class UpdateBillDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() dueDate?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}(-\d{2})?$/, { message: 'billingMonth must look like 2026-11' }) billingMonth?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) productName?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(HOURS, { message: 'hoursPurchased must be a number with at most 2 decimals' }) hoursPurchased?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(MONEY, { message: 'discountAmount must be an amount with at most 2 decimals' }) discountAmount?: string;
  @ApiPropertyOptional({ description: 'Send an empty string to clear the notes' }) @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional({ type: [BillLineItemDto] })
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BillLineItemDto)
  lineItems?: BillLineItemDto[];
}

/** What the parent said about the rest of a part payment. */
export class NextPaymentDto {
  @ApiProperty({ enum: ['PROMISED_TO_PAY', 'NO_ANSWER'], description: 'PROMISED_TO_PAY: the parent pays on the date. NO_ANSWER: call again on the date' })
  @IsIn(['PROMISED_TO_PAY', 'NO_ANSWER'], { message: 'Choose what the parent said.' }) outcome: 'PROMISED_TO_PAY' | 'NO_ANSWER';
  @ApiProperty({ example: '2027-01-10' }) @Matches(DAY, { message: 'Choose the date.' }) date: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

export class CancelBillDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

export class ListBillsQueryDto {
  @ApiPropertyOptional({ enum: ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'] })
  @IsOptional() @IsString() paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED';
  @ApiPropertyOptional({ enum: BillSourceDepartment }) @IsOptional() @IsEnum(BillSourceDepartment) department?: BillSourceDepartment;
  @ApiPropertyOptional({ example: '2026-11' }) @IsOptional() @Matches(/^\d{4}-\d{2}$/) billingMonth?: string;
  @ApiPropertyOptional({ description: 'Bill number, student or parent name' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Bill date (the day it was created), from' }) @IsOptional() @Matches(DAY, { message: 'from must look like 2026-11-01' }) from?: string;
  @ApiPropertyOptional({ example: '2026-11-30', description: 'Bill date, to (inclusive)' }) @IsOptional() @Matches(DAY, { message: 'to must look like 2026-11-30' }) to?: string;
  @ApiPropertyOptional({ enum: BillType, description: 'Billing model' }) @IsOptional() @IsEnum(BillType) billType?: BillType;
  @ApiPropertyOptional({ description: 'Product or course name, exact' }) @IsOptional() @IsString() @MaxLength(120) product?: string;
  @ApiPropertyOptional({ description: 'User who created the bill' }) @IsOptional() @IsUUID() createdBy?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string;
  @ApiPropertyOptional({ default: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

// ── Payment submissions ──────────────────────────────────────────────────────

export class SubmitPaymentDto {
  @ApiProperty({ example: '600.00' }) @Matches(MONEY, { message: 'amountReceived must be an amount with at most 2 decimals' }) amountReceived: string;
  @ApiProperty({ example: '2026-11-25' }) @IsDateString() paymentDate: string;
  @ApiProperty({ example: 'Bank transfer', enum: PAYMENT_METHODS })
  @IsIn(PAYMENT_METHODS, { message: `paymentMethod ${PAYMENT_METHOD_MESSAGE}` }) paymentMethod: string;
  @ApiProperty({ enum: FinanceAccountType, description: 'Whether the money went to a bank account or was taken as cash. Finance picks the exact account when verifying.' })
  @IsEnum(FinanceAccountType, { message: 'receivedInto must be BANK or CASH' }) receivedInto: FinanceAccountType;
  @ApiPropertyOptional({ description: 'The bank or cash account the parent paid into. It decides receivedInto.' }) @IsOptional() @IsUUID() accountId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) transactionReference?: string;
  @ApiPropertyOptional({ description: 'Link to the screenshot, receipt or bank reference' }) @IsOptional() @IsString() @MaxLength(500) evidenceUrl?: string;
  @ApiProperty({ description: 'Client-generated unique key so a retry never creates a second submission' })
  @IsString() @IsNotEmpty() @MaxLength(120) idempotencyKey: string;
  @ApiPropertyOptional({ description: 'When the parent again paid only part: when the rest is due' }) @IsOptional() @Matches(DAY, { message: 'Choose the date the rest is due.' }) restDueDate?: string;
  @ApiPropertyOptional({ description: 'The sender saw the "looks like the same payment" warning and says it is a different one' }) @IsOptional() @IsBoolean() confirmDuplicate?: boolean;
}

/** Sending a quotation to Finance: what the parent paid for it. The bill's amounts come from the quotation. */
export class SendQuotationPaymentDto {
  @ApiProperty({ example: '600.00', description: 'What the parent paid. More than the quotation is allowed: the extra is noted for Finance.' })
  @Matches(MONEY, { message: 'amountReceived must be an amount with at most 2 decimals' }) amountReceived: string;
  @ApiProperty({ example: '2026-12-22' }) @IsDateString() paymentDate: string;
  @ApiProperty({ enum: PAYMENT_METHODS }) @IsIn(PAYMENT_METHODS, { message: `paymentMethod ${PAYMENT_METHOD_MESSAGE}` }) paymentMethod: string;
  @ApiProperty({ enum: FinanceAccountType }) @IsEnum(FinanceAccountType, { message: 'receivedInto must be BANK or CASH' }) receivedInto: FinanceAccountType;
  @ApiPropertyOptional({ description: 'The bank or cash account the parent paid into. It decides receivedInto.' }) @IsOptional() @IsUUID() accountId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) transactionReference?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) evidenceUrl?: string;
  @ApiPropertyOptional({ description: 'Required when the parent paid only part: when the rest is due' }) @IsOptional() @IsDateString() restDueDate?: string;
  @ApiPropertyOptional({ example: '2027-01', description: 'After enrolment: the month this payment covers. Leave out for the current month.' })
  @IsOptional() @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'billingMonth must look like 2027-01' }) billingMonth?: string;
  @ApiPropertyOptional({ description: 'The person saw the "may be for the same thing" warning and wants the bill anyway' }) @IsOptional() @IsBoolean() confirmDuplicate?: boolean;
}

export class PaymentAccountsQueryDto {
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency: Currency;
}

export class ResubmitPaymentDto {
  @ApiProperty() @Matches(MONEY, { message: 'amountReceived must be an amount with at most 2 decimals' }) amountReceived: string;
  @ApiProperty() @IsDateString() paymentDate: string;
  @ApiProperty({ enum: PAYMENT_METHODS }) @IsIn(PAYMENT_METHODS, { message: `paymentMethod ${PAYMENT_METHOD_MESSAGE}` }) paymentMethod: string;
  @ApiProperty({ enum: FinanceAccountType }) @IsEnum(FinanceAccountType, { message: 'receivedInto must be BANK or CASH' }) receivedInto: FinanceAccountType;
  @ApiPropertyOptional({ description: 'The bank or cash account the parent paid into. It decides receivedInto.' }) @IsOptional() @IsUUID() accountId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) transactionReference?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) evidenceUrl?: string;
  @ApiPropertyOptional({ description: 'The sender saw the "looks like the same payment" warning and says it is a different one' }) @IsOptional() @IsBoolean() confirmDuplicate?: boolean;
}

export class VerifyPaymentDto {
  @ApiProperty({ description: 'The account that actually received the money' }) @IsString() @IsNotEmpty() accountId: string;
  @ApiPropertyOptional({ description: 'Required when the bill was edited after this payment was submitted' })
  @IsOptional() @IsBoolean() confirmBillChange?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ReviewNoteDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) note: string;
}

export class ReverseCollectionDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

export class ListSubmissionsQueryDto {
  @ApiPropertyOptional({ enum: ['PENDING_VERIFICATION', 'VERIFIED', 'RETURNED', 'REJECTED', 'ALL'], description: 'Leave out for the verification queue (pending, oldest first); any value lists newest first' })
  @IsOptional() @IsIn(['PENDING_VERIFICATION', 'VERIFIED', 'RETURNED', 'REJECTED', 'ALL']) status?: 'PENDING_VERIFICATION' | 'VERIFIED' | 'RETURNED' | 'REJECTED' | 'ALL';
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Submitted on or after' }) @IsOptional() @Matches(DAY, { message: 'from must look like 2026-11-01' }) from?: string;
  @ApiPropertyOptional({ example: '2026-11-30', description: 'Submitted on or before' }) @IsOptional() @Matches(DAY, { message: 'to must look like 2026-11-30' }) to?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() submittedBy?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() verifiedBy?: string;
  @ApiPropertyOptional({ enum: BillSourceDepartment }) @IsOptional() @IsEnum(BillSourceDepartment) department?: BillSourceDepartment;
  @ApiPropertyOptional({ enum: FinanceAccountType }) @IsOptional() @IsEnum(FinanceAccountType) receivedInto?: FinanceAccountType;
  @ApiPropertyOptional({ description: 'Bill number, student name or transaction reference' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string;
  @ApiPropertyOptional({ default: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

// ── Receipts ─────────────────────────────────────────────────────────────────

export class ListReceiptsQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01', description: 'Receipt date (when Finance verified the payment), from' })
  @IsOptional() @Matches(DAY, { message: 'from must look like 2026-11-01' }) from?: string;
  @ApiPropertyOptional({ example: '2026-11-30', description: 'Receipt date, to (inclusive)' })
  @IsOptional() @Matches(DAY, { message: 'to must look like 2026-11-30' }) to?: string;
  @ApiPropertyOptional({ enum: BillSourceDepartment }) @IsOptional() @IsEnum(BillSourceDepartment) department?: BillSourceDepartment;
  @ApiPropertyOptional({ example: '2026-11', description: 'Billing month of the bill' }) @IsOptional() @Matches(/^\d{4}-\d{2}$/) billingMonth?: string;
  @ApiPropertyOptional({ enum: ['GENERATED', 'VOID'], description: 'Void receipts belong to reversed payments' })
  @IsOptional() @IsIn(['GENERATED', 'VOID']) status?: 'GENERATED' | 'VOID';
  @ApiPropertyOptional({ description: 'Receipt or bill number, student or parent name, or transaction reference' })
  @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
