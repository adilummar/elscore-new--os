import { LeadSource } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEmail, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateLeadDto {
  @IsString()
  @IsOptional()
  @MaxLength(100)
  firstName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  lastName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  primaryPhone?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  altPhone1?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  altPhone2?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  whatsappNumber?: string;

  /** The parent's email. An empty box clears it. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsEmail({}, { message: 'Enter a valid email address' })
  @IsOptional()
  @MaxLength(254)
  email?: string | null;

  @IsEnum(LeadSource)
  @IsOptional()
  source?: LeadSource;
}
