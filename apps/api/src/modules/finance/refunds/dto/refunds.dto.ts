import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;

export class RequestRefundDto {
  @ApiProperty() @IsString() @IsNotEmpty() collectionId: string;
  @ApiProperty({ example: '150.00' }) @Matches(MONEY, { message: 'amount must be an amount with at most 2 decimals' }) amount: string;
  @ApiProperty() @IsString() @IsNotEmpty() @MaxLength(1000) reason: string;
}

export class DecideRefundDto {
  @ApiProperty() @IsBoolean() approve: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class ListRefundsQueryDto {
  @ApiPropertyOptional({ enum: ['REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED'] }) @IsOptional() @IsIn(['REQUESTED', 'APPROVED', 'REJECTED', 'CANCELLED']) status?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() collectionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() invoiceId?: string;
}
