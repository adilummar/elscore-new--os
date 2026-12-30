import { IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { SalesTargetType } from '@prisma/client';

export class SetSalesTargetDto {
  @IsString()
  userId!: string;

  @IsNumber()
  periodMonth!: number;

  @IsNumber()
  periodYear!: number;

  @IsEnum(SalesTargetType)
  targetType!: SalesTargetType;

  /** Percent, or the AED target of a money target (0 when it is in INR only). */
  @IsNumber()
  targetValue!: number;

  /** Money targets only: a second target, in INR. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  targetValueInr?: number;
}
