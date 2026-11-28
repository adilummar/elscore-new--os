import { Controller, Post, Body, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';

import { CurrentUser } from '../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import { RequestRefundDto } from './dto/payment.dto';
import { PaymentService } from './payment.service';

@ApiTags('finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  // The old direct payment endpoints (record / reverse) are retired. Payments now come from verified
  // submissions (POST /finance/submissions/:id/verify) and are reversed through collections.

  @Post('refunds/request')
  @RequirePermissions('finance.refund.request')
  @ApiOperation({ summary: 'Request a refund' })
  requestRefund(@Body() dto: RequestRefundDto, @CurrentUser() user: any) {
    return this.paymentService.requestRefund(dto, user.id);
  }
}
