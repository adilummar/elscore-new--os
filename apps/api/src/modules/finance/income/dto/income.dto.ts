import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BillSourceDepartment, BillType, Currency, InvoiceLineItemType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const MONEY = /^\d{1,10}(\.\d{1,2})?$/;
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
  @ApiPropertyOptional({ description: 'Required for recurring tuition' })
  @IsOptional() @Matches(HOURS, { message: 'hoursPurchased must be a number with at most 2 decimals' }) hoursPurchased?: string;
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency: Currency;
  @ApiProperty({ example: '2026-12-05' }) @IsDateString() dueDate: string;
  @ApiPropertyOptional({ example: '0.00' })
  @IsOptional() @Matches(MONEY, { message: 'discountAmount must be an amount with at most 2 decimals' }) discountAmount?: string;
  @ApiProperty({ type: [BillLineItemDto] })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BillLineItemDto)
  lineItems: BillLineItemDto[];
}

/** Corrections edit the same bill (same Bill ID); every edit needs a reason and is kept in the history. */
export class UpdateBillDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() dueDate?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}(-\d{2})?$/, { message: 'billingMonth must look like 2026-11' }) billingMonth?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) productName?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(HOURS, { message: 'hoursPurchased must be a number with at most 2 decimals' }) hoursPurchased?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(MONEY, { message: 'discountAmount must be an amount with at most 2 decimals' }) discountAmount?: string;
  @ApiPropertyOptional({ type: [BillLineItemDto] })
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => BillLineItemDto)
  lineItems?: BillLineItemDto[];
}

export class CancelBillDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

export class ListBillsQueryDto {
  @ApiPropertyOptional({ enum: ['UNPAID', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'] })
  @IsOptional() @IsString() paymentStatus?: 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'OVERDUE' | 'CANCELLED';
  @ApiPropertyOptional({ enum: BillSourceDepartment }) @IsOptional() @IsEnum(BillSourceDepartment) department?: BillSourceDepartment;
  @ApiPropertyOptional({ example: '2026-11' }) @IsOptional() @Matches(/^\d{4}-\d{2}$/) billingMonth?: string;
  @ApiPropertyOptional({ description: 'Bill number or student name' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string;
  @ApiPropertyOptional({ default: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

// ── Payment submissions ──────────────────────────────────────────────────────

export class SubmitPaymentDto {
  @ApiProperty({ example: '600.00' }) @Matches(MONEY, { message: 'amountReceived must be an amount with at most 2 decimals' }) amountReceived: string;
  @ApiProperty({ example: '2026-11-25' }) @IsDateString() paymentDate: string;
  @ApiProperty({ example: 'Bank transfer', description: 'Bank transfer, UPI, cash, or another configured method' })
  @IsString() @IsNotEmpty() @MaxLength(60) paymentMethod: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) transactionReference?: string;
  @ApiPropertyOptional({ description: 'Link to the screenshot, receipt or bank reference' }) @IsOptional() @IsString() @MaxLength(500) evidenceUrl?: string;
  @ApiProperty({ description: 'Client-generated unique key so a retry never creates a second submission' })
  @IsString() @IsNotEmpty() @MaxLength(120) idempotencyKey: string;
}

export class ResubmitPaymentDto {
  @ApiProperty() @Matches(MONEY, { message: 'amountReceived must be an amount with at most 2 decimals' }) amountReceived: string;
  @ApiProperty() @IsDateString() paymentDate: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(60) paymentMethod: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) transactionReference?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) evidenceUrl?: string;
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
  @ApiPropertyOptional({ enum: ['PENDING_VERIFICATION', 'VERIFIED', 'RETURNED', 'REJECTED'] })
  @IsOptional() @IsString() status?: 'PENDING_VERIFICATION' | 'VERIFIED' | 'RETURNED' | 'REJECTED';
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string;
  @ApiPropertyOptional({ default: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
