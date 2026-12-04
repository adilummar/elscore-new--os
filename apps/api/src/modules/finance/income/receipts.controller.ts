import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';

import { ListReceiptsQueryDto } from './dto/income.dto';
import { renderReceiptPdf } from './receipt-pdf.util';
import { ReceiptService } from './receipt.service';

/**
 * Receipts for verified bill payments. Like bills, there is no single static permission: anyone who
 * may see a bill may see and download its receipts, and ReceiptService applies that scope.
 */
@ApiTags('finance-income')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/receipts')
export class ReceiptsController {
  constructor(private readonly receipts: ReceiptService) {}

  @Get()
  @ApiOperation({ summary: 'Receipts for the bills you may see, newest first' })
  listReceipts(@Query() query: ListReceiptsQueryDto, @CurrentUser() user: RequestUser) {
    return this.receipts.list(query, user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'One receipt with its bill, student and payment details' })
  getReceipt(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.receipts.get(id, user.id);
  }

  @Get(':id/pdf')
  @ApiOperation({ summary: 'Download a receipt as a PDF (same visibility rules as the bill)' })
  async receiptPdf(@Param('id') id: string, @CurrentUser() user: RequestUser, @Res() res: Response) {
    const receipt = await this.receipts.get(id, user.id);
    const buffer = await renderReceiptPdf(receipt);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${receipt.businessId}.pdf"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }
}
