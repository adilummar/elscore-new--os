import { Currency, HoursPeriod } from '@prisma/client';
import { IsBoolean, IsDateString, IsIn, IsString, IsNumber, IsOptional, Min, IsArray, ValidateNested, IsUUID, IsEnum, IsNotEmpty, MaxLength } from 'class-validator';
import { Type } from 'class-transformer';

export class SubjectHoursDto {
  @IsUUID()
  subjectId!: string;

  @IsNumber()
  @Min(0.01)
  monthlyHours!: number;

  /** How the hours were agreed with the parent. monthlyHours is always the four-week amount. */
  @IsOptional()
  @IsEnum(HoursPeriod)
  hoursPeriod?: HoursPeriod;

  /** Offer rate for this subject only. Ignored when the quotation has an all-subjects offerHourlyRate. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  offerHourlyRate?: number;
}

export class GenerateQuotationDto {
  @IsString()
  studentId!: string;

  /** Left out: the currency the student is billed in, was last quoted in, or the usual one for the parent's phone number. */
  @IsOptional()
  @IsEnum(Currency)
  currency?: Currency;

  @IsOptional()
  @IsNumber()
  @Min(0)
  offerHourlyRate?: number;

  @IsOptional()
  @IsString()
  quotationNotes?: string;

  /** A second child of the family: leave the registration fee out. Sales Head only. */
  @IsOptional()
  @IsBoolean()
  removeFee?: boolean;

  /** Needed when the quotation is generated without the fee. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  feeRemovedReason?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SubjectHoursDto)
  subjectHours?: SubjectHoursDto[];
}

/** The Sales Head answers for the version on their screen: a change made meanwhile is refused. */
export class VerifyQuotationDto {
  @IsDateString()
  version!: string;
}

export class RejectQuotationDto extends VerifyQuotationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class EditQuotationDto extends GenerateQuotationDto {
  @IsDateString()
  version!: string;
}

export class HeadCheckListQueryDto {
  @IsOptional()
  @IsIn(['PENDING', 'APPROVED', 'REJECTED'])
  state?: 'PENDING' | 'APPROVED' | 'REJECTED';
}

export class WithdrawQuotationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class FinanceQuotationListQueryDto {
  @IsOptional()
  @IsString()
  state?: 'waiting' | 'returned' | 'accepted' | 'all';
}
