import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Give a tutor a slab (first slab: this month or an earlier one; a change: from next month). The reason is mandatory. */
export class AssignTutorSlabDto {
  @ApiProperty()
  @IsUUID()
  slabId: string;

  @ApiProperty({ required: false, example: '2026-10', description: 'First slab only: the month it starts. This month when left out.' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'The start month must look like 2026-10' })
  fromMonth?: string;

  @ApiProperty({ example: 'Promoted after the quarterly review' })
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'A reason is required' })
  @MaxLength(500)
  reason: string;
}

export class CancelSlabChangeDto {
  @ApiProperty({ example: 'Entered for the wrong tutor' })
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'A reason is required' })
  @MaxLength(500)
  reason: string;
}
