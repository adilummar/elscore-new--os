import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class SkipDemoDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
