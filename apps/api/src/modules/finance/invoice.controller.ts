import { Controller, Param, UseGuards, Get, Res } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';

import { JwtAuthGuard } from '../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';

import { InvoiceService } from './invoice.service';


@ApiTags('finance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/invoices')
export class InvoiceController {
  constructor(private readonly invoiceService: InvoiceService) {}

  // Creating, issuing and voiding invoices through Finance is retired: bills are created by Sales or
  // Academics (POST /finance/bills) and cancelled there. Reads and the PDF below remain.

  @Get(':id')
  @RequirePermissions('finance.invoice.read')
  @ApiOperation({ summary: 'Get invoice details' })
  getInvoice(@Param('id') id: string) {
    return this.invoiceService.getInvoice(id);
  }

  @Get(':id/pdf')
  @RequirePermissions('finance.invoice.read')
  @ApiOperation({ summary: 'Download invoice PDF' })
  async downloadPdf(@Param('id') id: string, @Res() res: Response) {
    const buffer = await this.invoiceService.generatePdf(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="invoice-${id}.pdf"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }
}
