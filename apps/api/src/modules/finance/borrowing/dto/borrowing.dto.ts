import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Currency } from '@prisma/client';
import { IsBoolean, IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

import { PAYMENT_METHOD_MESSAGE, PAYMENT_METHODS } from '../../payment-methods';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONEY_MESSAGE = 'amount must be an amount with at most 2 decimals';
const DAY_MESSAGE = 'must be a date like 2026-12-10';

export const BORROWING_DIRECTIONS = ['BORROWED', 'LENT'] as const;
export const BORROWING_STATUSES = ['OPEN', 'SETTLED', 'CANCELLED'] as const;

export class CreateBorrowingDto {
  @ApiProperty({ enum: BORROWING_DIRECTIONS, description: 'BORROWED: we owe it back. LENT: they owe it back.' })
  @IsIn(BORROWING_DIRECTIONS)
  direction: (typeof BORROWING_DIRECTIONS)[number];

  @ApiProperty({ description: 'Who the money is from or to (free text for now)' })
  @IsString() @IsNotEmpty() @MaxLength(200)
  partyName: string;

  @ApiPropertyOptional({ description: 'Phone or other contact' })
  @IsOptional() @IsString() @MaxLength(200)
  partyContact?: string;

  @ApiProperty({ example: '5000.00' })
  @Matches(MONEY, { message: MONEY_MESSAGE })
  amount: string;

  @ApiProperty({ enum: Currency })
  @IsEnum(Currency)
  currency: Currency;

  @ApiProperty({ example: '2026-12-10', description: 'When the money changed hands' })
  @Matches(DAY, { message: `startDate ${DAY_MESSAGE}` })
  startDate: string;

  @ApiPropertyOptional({ example: '2027-03-31' })
  @IsOptional() @Matches(DAY, { message: `expectedReturnDate ${DAY_MESSAGE}` })
  expectedReturnDate?: string;

  @ApiProperty({ description: 'True when it existed before it was entered here: no account moves at the start' })
  @IsBoolean()
  openingBalance: boolean;

  @ApiPropertyOptional({ description: 'Account the money came into or went out of. Required unless openingBalance.' })
  @ValidateIf((o: CreateBorrowingDto) => !o.openingBalance)
  @IsString() @IsNotEmpty()
  accountId?: string;

  @ApiPropertyOptional({ enum: PAYMENT_METHODS })
  @IsOptional() @IsIn(PAYMENT_METHODS, { message: `paymentMethod ${PAYMENT_METHOD_MESSAGE}` })
  paymentMethod?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional({ description: 'Finance document id of an uploaded proof' }) @IsOptional() @IsString() @MaxLength(200) evidenceRef?: string;

  @ApiProperty({ description: 'One key per opened form' })
  @IsString() @IsNotEmpty() @MaxLength(100)
  idempotencyKey: string;
}

export class RecordRepaymentDto {
  @ApiProperty({ example: '1000.00' })
  @Matches(MONEY, { message: MONEY_MESSAGE })
  amount: string;

  @ApiProperty({ example: '2026-12-10' })
  @Matches(DAY, { message: `date ${DAY_MESSAGE}` })
  date: string;

  @ApiProperty() @IsString() @IsNotEmpty() accountId: string;

  @ApiPropertyOptional({ enum: PAYMENT_METHODS })
  @IsOptional() @IsIn(PAYMENT_METHODS, { message: `paymentMethod ${PAYMENT_METHOD_MESSAGE}` })
  paymentMethod?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;

  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(100) idempotencyKey: string;
}

export class ReverseMovementDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

/** Only details that do not change what is owed. Send null to clear the expected return date. */
export class UpdateBorrowingDto {
  @ApiPropertyOptional({ example: '2027-03-31', nullable: true })
  @IsOptional() @ValidateIf((_o, v) => v !== null) @Matches(DAY, { message: `expectedReturnDate ${DAY_MESSAGE}` })
  expectedReturnDate?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) partyContact?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class ListBorrowingsQueryDto {
  @ApiPropertyOptional({ enum: BORROWING_DIRECTIONS }) @IsOptional() @IsIn(BORROWING_DIRECTIONS) direction?: (typeof BORROWING_DIRECTIONS)[number];
  @ApiPropertyOptional({ enum: BORROWING_STATUSES }) @IsOptional() @IsIn(BORROWING_STATUSES) status?: (typeof BORROWING_STATUSES)[number];
  @ApiPropertyOptional({ description: 'Search the other party name' }) @IsOptional() @IsString() @MaxLength(100) search?: string;
}
