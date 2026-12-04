import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InvoiceStatus, InvoiceLineItemType, Prisma } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';

import { AuditService } from '../../common/audit/audit.service';
import { IdGeneratorService } from '../../common/id-generator/id-generator.service';
import { PrismaService, PrismaTxClient } from '../../common/prisma/prisma.service';

import { CreateInvoiceDto, CreateInvoiceLineItemDto, CreateInstallmentDto } from './dto/invoice.dto';


@Injectable()
export class InvoiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idGenerator: IdGeneratorService,
    private readonly auditService: AuditService,
  ) {}

  // createDraft / issueInvoice / voidInvoice were removed: bills are created and cancelled through
  // income/bill.service.ts by the department that owns them.

  async getInvoice(id: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        lineItems: true,
        installments: true,
        payments: {
          where: { status: 'SUCCESS' },
          include: { receipt: true },
        },
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return invoice;
  }

  async generatePdf(id: string): Promise<Buffer> {
    const invoice = await this.getInvoice(id);
    
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const PDFDocument = require('pdfkit');
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 50 });
        const buffers: Buffer[] = [];
        
        doc.on('data', (chunk: any) => buffers.push(chunk));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        // Basic Invoice PDF Structure
        doc.fontSize(20).text('INVOICE', { align: 'center' }).moveDown();
        doc.fontSize(12).text(`Business ID: ${invoice.businessId}`);
        doc.text(`Status: ${invoice.status}`);
        doc.text(`Student ID: ${invoice.studentId}`);
        doc.text(`Issued At: ${invoice.issuedAt ? invoice.issuedAt.toISOString() : 'N/A'}`);
        doc.moveDown();

        doc.fontSize(14).text('Line Items:', { underline: true }).moveDown(0.5);
        invoice.lineItems.forEach((item) => {
          doc.fontSize(12).text(`- ${item.type}: ${item.description}`);
          doc.text(`  Qty: ${item.quantity} | Unit: ${item.unitAmount} | Total: ${item.totalAmount}`);
          doc.moveDown(0.5);
        });

        doc.moveDown();
        doc.fontSize(14).text('Summary:', { underline: true }).moveDown(0.5);
        doc.fontSize(12).text(`Subtotal: ${invoice.subtotal.toString()}`);
        doc.text(`Discount: ${invoice.discountAmount.toString()}`);
        doc.text(`Total: ${invoice.total.toString()}`);
        doc.text(`Amount Paid: ${invoice.amountPaid.toString()}`);
        doc.text(`Outstanding: ${invoice.outstanding.toString()}`);

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}
