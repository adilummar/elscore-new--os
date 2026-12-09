import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Currency,
  FinanceAccountStatus,
  FinanceAccountType,
  LedgerDirection,
  LedgerSourceModule,
  ReconciliationStatus,
  StatementStatus,
  TransferStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  IsUUID,
  ValidateNested,
} from 'class-validator';

import { PAYMENT_METHODS, PAYMENT_METHOD_MESSAGE } from '../../payment-methods';

/** Money is sent as a decimal string ("1250.50") so no float rounding ever happens. */
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const RATE = /^\d{1,10}(\.\d{1,8})?$/;
const MONEY_MESSAGE = 'must be a positive amount with at most 2 decimals';

export class CreateAccountDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(120) name: string;
  @ApiProperty({ enum: FinanceAccountType }) @IsEnum(FinanceAccountType) type: FinanceAccountType;
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) currency: Currency;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) institution?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) country?: string;
  @ApiProperty({ example: '0.00' }) @Matches(/^\d{1,12}(\.\d{1,2})?$/, { message: `openingBalance ${MONEY_MESSAGE}` })
  openingBalance: string;
  @ApiProperty({ example: '2026-11-01' }) @IsDateString() openingBalanceDate: string;
}

export class UpdateAccountDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @IsNotEmpty() @MaxLength(120) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) institution?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(80) country?: string;
}

export class DeactivateAccountDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
  @ApiPropertyOptional({ description: 'Required when the closing balance is not zero: where the remaining funds went' })
  @IsOptional() @IsString() @MaxLength(500) remainingFundsNote?: string;
}

export class ListAccountsQueryDto {
  @ApiPropertyOptional({ enum: FinanceAccountStatus }) @IsOptional() @IsEnum(FinanceAccountStatus) status?: FinanceAccountStatus;
  @ApiPropertyOptional({ enum: FinanceAccountType }) @IsOptional() @IsEnum(FinanceAccountType) type?: FinanceAccountType;
  @ApiPropertyOptional({ enum: Currency }) @IsOptional() @IsEnum(Currency) currency?: Currency;
  @ApiPropertyOptional() @IsOptional() @IsString() country?: string;
}

export class SummaryQueryDto {
  @ApiPropertyOptional({ enum: Currency, description: 'Currency to consolidate into' })
  @IsOptional() @IsEnum(Currency) reportingCurrency?: Currency;
  @ApiPropertyOptional({ description: 'Balances as of this date (default today)' })
  @IsOptional() @IsDateString() asOf?: string;
  @ApiPropertyOptional({ description: 'Use only exchange rates entered by this moment, to reproduce an earlier report' })
  @IsOptional() @IsDateString() ratesKnownAt?: string;
}

export class ListEntriesQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ enum: LedgerDirection }) @IsOptional() @IsEnum(LedgerDirection) direction?: LedgerDirection;
  @ApiPropertyOptional({ enum: LedgerSourceModule }) @IsOptional() @IsEnum(LedgerSourceModule) sourceModule?: LedgerSourceModule;
  @ApiPropertyOptional({ enum: ReconciliationStatus }) @IsOptional() @IsEnum(ReconciliationStatus) reconciliation?: ReconciliationStatus;
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string;
  @ApiPropertyOptional({ default: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

/** A direct bank/cash item that no other module creates (bank fee, interest, etc.). */
export class PostDirectEntryDto {
  @ApiProperty({ enum: LedgerDirection }) @IsEnum(LedgerDirection) direction: LedgerDirection;
  @ApiProperty({ example: '150.00' }) @Matches(MONEY, { message: `amount ${MONEY_MESSAGE}` }) amount: string;
  @ApiProperty() @IsDateString() entryDate: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(300) description: string;
  @ApiProperty({ description: 'Category such as BANK_FEE, INTEREST, OTHER' }) @IsString() @IsNotEmpty() @MaxLength(60) category: string;
  @ApiPropertyOptional({ enum: PAYMENT_METHODS }) @IsOptional() @IsIn(PAYMENT_METHODS, { message: `paymentMethod ${PAYMENT_METHOD_MESSAGE}` }) paymentMethod?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) bankReference?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) evidenceRef?: string;
  @ApiProperty({ description: 'Client-generated unique key so a retry never posts twice' })
  @IsString() @IsNotEmpty() @MaxLength(120) idempotencyKey: string;
}

export class ReverseEntryDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

export class CreateTransferDto {
  @ApiProperty() @IsString() @IsNotEmpty() sourceAccountId: string;
  @ApiProperty() @IsString() @IsNotEmpty() destinationAccountId: string;
  @ApiProperty({ example: '1000.00' }) @Matches(MONEY, { message: `amountSent ${MONEY_MESSAGE}` }) amountSent: string;
  @ApiProperty({ example: '1000.00' }) @Matches(MONEY, { message: `amountReceived ${MONEY_MESSAGE}` }) amountReceived: string;
  @ApiPropertyOptional({ description: 'Required when the two accounts use different currencies' })
  @IsOptional() @Matches(RATE, { message: 'exchangeRate must be a positive number with at most 8 decimals' }) exchangeRate?: string;
  @ApiPropertyOptional({ example: '5.00', description: 'Bank charges, taken from the source account as a separate entry' })
  @IsOptional() @Matches(/^\d{1,12}(\.\d{1,2})?$/, { message: `chargesAmount ${MONEY_MESSAGE}` }) chargesAmount?: string;
  @ApiProperty() @IsDateString() transferDate: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) reference?: string;
}

export class ListTransfersQueryDto {
  @ApiPropertyOptional({ enum: TransferStatus }) @IsOptional() @IsEnum(TransferStatus) status?: TransferStatus;
  @ApiPropertyOptional({ description: 'Transfers into or out of this account' }) @IsOptional() @IsUUID() accountId?: string;
  @ApiPropertyOptional({ description: 'Transfer date from (inclusive)' }) @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional({ description: 'Transfer date to (inclusive)' }) @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ description: 'Transfer number or reference' }) @IsOptional() @IsString() @MaxLength(80) search?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() cursor?: string;
  @ApiPropertyOptional({ default: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class SetExchangeRateDto {
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) fromCurrency: Currency;
  @ApiProperty({ enum: Currency }) @IsEnum(Currency) toCurrency: Currency;
  @ApiProperty({ example: '22.65', description: '1 unit of fromCurrency in toCurrency' })
  @Matches(RATE, { message: 'rate must be a positive number with at most 8 decimals' }) rate: string;
  @ApiProperty({ example: '2026-11-27' }) @IsDateString() rateDate: string;
}

// ── Reconciliation ───────────────────────────────────────────────────────────

const SIGNED_MONEY = /^-?\d{1,12}(\.\d{1,2})?$/;

export class StatementLineInputDto {
  @ApiProperty({ example: '2026-11-05' }) @IsDateString() lineDate: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(300) description: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(120) reference?: string;
  @ApiProperty({ enum: LedgerDirection }) @IsEnum(LedgerDirection) direction: LedgerDirection;
  @ApiProperty({ example: '250.00' }) @Matches(MONEY, { message: `amount ${MONEY_MESSAGE}` }) amount: string;
}

export class ImportStatementDto {
  @ApiProperty({ example: '2026-11-01' }) @IsDateString() periodStart: string;
  @ApiProperty({ example: '2026-11-30' }) @IsDateString() periodEnd: string;
  @ApiProperty({ example: '1000.00', description: 'Balance on the statement at the start of the period (may be negative)' })
  @Matches(SIGNED_MONEY, { message: 'openingBalance must be an amount with at most 2 decimals' }) openingBalance: string;
  @ApiProperty({ example: '1250.00', description: 'Balance on the statement at the end of the period (may be negative)' })
  @Matches(SIGNED_MONEY, { message: 'closingBalance must be an amount with at most 2 decimals' }) closingBalance: string;
  @ApiProperty({ type: [StatementLineInputDto] })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => StatementLineInputDto)
  lines: StatementLineInputDto[];
}

export class ParseCsvDto {
  @ApiProperty({ description: 'Raw CSV text of the bank statement export' })
  @IsString() @IsNotEmpty() @MaxLength(2_000_000) csv: string;
}

export class ListStatementsQueryDto {
  @ApiPropertyOptional({ enum: StatementStatus }) @IsOptional() @IsEnum(StatementStatus) status?: StatementStatus;
}

export class SuggestionsQueryDto {
  @ApiPropertyOptional({ default: 10, description: 'How many days either side of the statement line to look' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(90) windowDays?: number;
}

export class MatchPairDto {
  @ApiProperty() @IsString() @IsNotEmpty() lineId: string;
  @ApiProperty() @IsString() @IsNotEmpty() entryId: string;
}

export class ConfirmMatchesDto {
  @ApiProperty({ type: [MatchPairDto] })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => MatchPairDto)
  matches: MatchPairDto[];
}

export class RecordMissingDto {
  @ApiProperty({ description: 'Category such as BANK_FEE, INTEREST, OTHER' }) @IsString() @IsNotEmpty() @MaxLength(60) category: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) evidenceRef?: string;
}

export class AdjustLineDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) reason: string;
}

export class FlagLineDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) note: string;
}

export class ReturnStatementDto {
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(500) note: string;
}
