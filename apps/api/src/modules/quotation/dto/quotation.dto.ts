import { HoursPeriod } from '@prisma/client';
import { IsString, IsNumber, IsOptional, Min, IsArray, ValidateNested, IsUUID, IsBoolean, IsEnum } from 'class-validator';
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

  @IsOptional()
  @IsNumber()
  @Min(0)
  offerHourlyRate?: number;

  @IsOptional()
  @IsString()
  quotationNotes?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SubjectHoursDto)
  subjectHours?: SubjectHoursDto[];
}


export class SendQuotationToFinanceDto {
  /** Sales confirms the payment screenshot was shared with Finance. Must be true. */
  @IsBoolean()
  paymentScreenshotShared!: boolean;
}

export class AcceptQuotationDto {
  /** Finance confirms it checked the payment screenshot Sales shared. Must be true. */
  @IsBoolean()
  paymentScreenshotChecked!: boolean;
}

export class FinanceQuotationListQueryDto {
  @IsOptional()
  @IsString()
  state?: 'waiting' | 'accepted' | 'all';
}
