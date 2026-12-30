import { LeadSource } from '@prisma/client';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsEmail, IsEnum, IsIn, IsNotEmpty, IsObject, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';

import { IsCompletePhone } from '../lead-phone';

export const MAX_BULK_ASSIGN = 200;
export const MAX_IMPORT_BATCH = 50;
export const MAX_IMPORT_FILE = 1000;

const blankToUndefined = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value);

export class BulkAssignDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_BULK_ASSIGN, { message: `Choose up to ${MAX_BULK_ASSIGN} leads at a time` })
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  leadIds!: string[];

  @IsIn(['PERSON', 'ROUND_ROBIN'])
  assign!: 'PERSON' | 'ROUND_ROBIN';

  @ValidateIf((o: BulkAssignDto) => o.assign === 'PERSON')
  @IsUUID(undefined, { message: 'Choose who gets the leads' })
  assignedToUserId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  reason?: string;
}

export class ImportCheckDto {
  @IsArray()
  @ArrayMaxSize(MAX_IMPORT_FILE)
  @IsString({ each: true })
  phones!: string[];
}

/** One line of the file. Checked on its own, so one bad line never stops the others. */
export class ImportLeadRowDto {
  @Transform(blankToUndefined)
  @IsString()
  @IsOptional()
  @MaxLength(100, { message: 'The name is too long' })
  firstName?: string;

  @IsString()
  @IsNotEmpty({ message: 'Phone number missing' })
  @IsCompletePhone()
  primaryPhone!: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsCompletePhone({ message: 'The WhatsApp number is not complete' })
  whatsappNumber?: string;

  @Transform(blankToUndefined)
  @IsOptional()
  @IsEmail({}, { message: 'The email address is not valid' })
  @MaxLength(254)
  email?: string;

  @IsEnum(LeadSource, { message: 'Unknown source' })
  source!: LeadSource;

  @Transform(blankToUndefined)
  @IsString()
  @IsOptional()
  @MaxLength(100, { message: 'The student name is too long' })
  studentName?: string;

  @Transform(blankToUndefined)
  @IsString()
  @IsOptional()
  @MaxLength(1000, { message: 'The note is longer than 1000 letters' })
  note?: string;
}

export class ImportLeadsDto {
  /** Kept as sent: the global pipe's type conversion would turn each line into an empty list. */
  @Transform(({ obj }: { obj: { rows: unknown } }) => obj.rows)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_IMPORT_BATCH)
  @IsObject({ each: true })
  rows!: Record<string, unknown>[];

  @IsIn(['PERSON', 'ROUND_ROBIN', 'NOBODY'])
  assign!: 'PERSON' | 'ROUND_ROBIN' | 'NOBODY';

  @ValidateIf((o: ImportLeadsDto) => o.assign === 'PERSON')
  @IsUUID(undefined, { message: 'Choose who gets the leads' })
  assignedToUserId?: string;
}
