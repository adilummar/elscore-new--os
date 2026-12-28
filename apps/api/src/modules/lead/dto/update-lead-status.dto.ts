import { LeadStatus } from '@prisma/client';
import { IsBoolean, IsEnum, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class UpdateLeadStatusDto {
  @IsEnum(LeadStatus)
  @IsNotEmpty()
  status!: LeadStatus;

  @IsString()
  @IsNotEmpty()
  reason!: string;

  @IsString()
  @IsOptional()
  note?: string;

  /** Only when closing the lead (Lost, Not Interested, Junk): also cancel its demos that are still open. */
  @IsBoolean()
  @IsOptional()
  cancelOpenDemos?: boolean;
}
