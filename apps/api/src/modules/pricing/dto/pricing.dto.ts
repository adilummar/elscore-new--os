import { Currency } from '@prisma/client';
import { IsString, IsInt, IsNumber, IsBoolean, IsOptional, IsEnum, Min } from 'class-validator';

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

  /** Which price list. AED when left out. */
  @IsOptional()
  @IsEnum(Currency)
  currency?: Currency;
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

  /** Which price list. AED when left out. */
  @IsOptional()
  @IsEnum(Currency)
  currency?: Currency;
}

export class UpdateExceptionalRateDto {
  @IsBoolean()
  isActive: boolean;
}

export class FinanceSettingQueryDto {
  @IsOptional()
  @IsEnum(Currency)
  currency?: Currency;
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

  /** The IBAN, or the IFSC code of an Indian account. */
  @IsString()
  iban: string;

  @IsOptional()
  @IsEnum(Currency)
  currency?: Currency;
}

