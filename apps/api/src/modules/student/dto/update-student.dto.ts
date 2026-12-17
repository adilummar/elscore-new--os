import { Type } from 'class-transformer';
import { IsDate, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class UpdateStudentDto {
  @IsString() @IsOptional() @MaxLength(100) firstName?: string;
  @IsString() @IsOptional() @MaxLength(100) lastName?: string;
  @Type(() => Date) @IsDate() @IsOptional() dateOfBirth?: Date;
  @IsString() @IsOptional() gender?: string;
  @IsString() @IsOptional() schoolName?: string;
  @IsString() @IsOptional() currentGrade?: string;
  @IsString() @IsOptional() cityLocation?: string;
  @IsString() @IsOptional() notes?: string;
  /** Class language, first asked when a demo is booked. Sales and the Demo team can correct it until the handover. */
  @IsString() @IsOptional() @IsNotEmpty() @MaxLength(50) @Matches(/\p{L}/u, { message: 'Enter a language name.' }) teachingLanguage?: string;
}
