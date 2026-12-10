import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import { BorrowingService } from './borrowing.service';
import { CreateBorrowingDto, ListBorrowingsQueryDto, RecordRepaymentDto, ReverseMovementDto, UpdateBorrowingDto } from './dto/borrowing.dto';

@ApiTags('finance-borrowing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/borrowings')
export class BorrowingController {
  constructor(private readonly borrowings: BorrowingService) {}

  @Get()
  @RequirePermissions('finance.borrowing.read')
  @ApiOperation({ summary: 'Money borrowed and lent, with what is still owed' })
  list(@Query() query: ListBorrowingsQueryDto) {
    return this.borrowings.list(query);
  }

  @Get('summary')
  @RequirePermissions('finance.borrowing.read')
  @ApiOperation({ summary: 'What we owe and what is owed to us now, per currency' })
  summary() {
    return this.borrowings.summary();
  }

  @Get(':id')
  @RequirePermissions('finance.borrowing.read')
  get(@Param('id') id: string) {
    return this.borrowings.get(id);
  }

  @Post()
  @RequirePermissions('finance.borrowing.manage')
  @ApiOperation({ summary: 'Record money borrowed or lent (moves money in the account), or an opening balance (moves none)' })
  create(@Body() dto: CreateBorrowingDto, @CurrentUser() user: RequestUser) {
    return this.borrowings.create(dto, user.id);
  }

  @Post(':id/repayments')
  @RequirePermissions('finance.borrowing.manage')
  @ApiOperation({ summary: 'Record part or all of it being paid back' })
  repay(@Param('id') id: string, @Body() dto: RecordRepaymentDto, @CurrentUser() user: RequestUser) {
    return this.borrowings.recordRepayment(id, dto, user.id);
  }

  @Post(':id/movements/:movementId/reverse')
  @RequirePermissions('finance.borrowing.manage')
  @ApiOperation({ summary: 'Undo a repayment, or the start (cancels the record) once no repayments remain' })
  reverse(@Param('id') id: string, @Param('movementId') movementId: string, @Body() dto: ReverseMovementDto, @CurrentUser() user: RequestUser) {
    return this.borrowings.reverseMovement(id, movementId, dto, user.id);
  }

  @Patch(':id')
  @RequirePermissions('finance.borrowing.manage')
  @ApiOperation({ summary: 'Change the expected return date, contact or notes (never the amount)' })
  update(@Param('id') id: string, @Body() dto: UpdateBorrowingDto, @CurrentUser() user: RequestUser) {
    return this.borrowings.update(id, dto, user.id);
  }
}
