import { Currency } from '@prisma/client';
import { IsString, IsInt, IsNumber, IsBoolean, IsOptional, Min, IsEnum } from 'class-validator';

export class CreatePricingSlabDto {
  @IsString()
  curriculumId: string;

  @IsInt()
  @Min(0)
  gradeFrom: number;

  @IsInt()
  @Min(0)
  gradeTo: number;

  @IsNumber()
  @Min(0)
  hourlyRate: number;

  @IsEnum(Currency)
  currency: Currency;
}

export class UpdatePricingSlabDto {
  @IsBoolean()
  isActive: boolean;
}

export class CreateExceptionalRateDto {
  @IsString()
  subjectId: string;

  /** Omit to apply the rate to every grade of the subject. */
  @IsOptional()
  @IsString()
  gradeId?: string;

  @IsNumber()
  @Min(0)
  hourlyRate: number;

  @IsEnum(Currency)
  currency: Currency;
}

export class UpdateExceptionalRateDto {
  @IsBoolean()
  isActive: boolean;
}

export class UpsertFinanceSettingDto {
  @IsNumber()
  @Min(0)
  registrationFee: number;

  @IsString()
  accountHolderName: string;

  @IsString()
  bankName: string;

  @IsString()
  accountNumber: string;

  /** IBAN, or the IFSC code when the currency is INR. */
  @IsString()
  iban: string;

  @IsEnum(Currency)
  currency: Currency;
}

export class FinanceSettingQueryDto {
  @IsOptional()
  @IsEnum(Currency)
  currency?: Currency;
}

