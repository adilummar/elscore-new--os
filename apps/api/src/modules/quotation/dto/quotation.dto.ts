import { IsString, IsNumber, IsOptional, Min, IsArray, ValidateNested, IsUUID } from 'class-validator';
import { Type } from 'class-transformer';

export class SubjectHoursDto {
  @IsUUID()
  subjectId!: string;

  @IsNumber()
  @Min(0.01)
  monthlyHours!: number;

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

