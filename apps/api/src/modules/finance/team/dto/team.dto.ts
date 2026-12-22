import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class SetTeamPermissionDto {
  @ApiProperty({ example: 'finance.expense.verify' }) @IsString() @IsNotEmpty() code: string;

  /** GRANT: give it although the role does not. REMOVE: take it away although the role gives it. ROLE: back to what the role gives. */
  @ApiProperty({ enum: ['GRANT', 'REMOVE', 'ROLE'] }) @IsIn(['GRANT', 'REMOVE', 'ROLE']) state: 'GRANT' | 'REMOVE' | 'ROLE';

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class TeamHistoryQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() userId?: string;
}
