import { Controller, Get, Post, Param, Body, Res, Query } from '@nestjs/common';
import { Response } from 'express';
import { QuotationService } from './quotation.service';
import { PdfService } from './pdf.service';
import { RequirePermissions } from '../../common/rbac/require-permissions.decorator';
import { CurrentUser } from '../../common/auth/decorators/current-user.decorator';
import { SendQuotationPaymentDto } from '../finance/income/dto/income.dto';
import { EditQuotationDto, FinanceQuotationListQueryDto, GenerateQuotationDto, HeadCheckListQueryDto, KnownRatesQueryDto, RejectQuotationDto, VerifyQuotationDto, WithdrawQuotationDto } from './dto/quotation.dto';
import { needsHead, VERIFY_QUOTATION_PERMISSION } from '../../common/quotation-check';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuthorizationService } from '../../common/rbac/authorization.service';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';

@Controller('quotations')
export class QuotationController {
  constructor(
    private readonly quotationService: QuotationService,
    private readonly pdfService: PdfService,
    private readonly prisma: PrismaService,
    private readonly authzService: AuthorizationService,
  ) {}

  @Get('finance')
  @RequirePermissions('quotation.finance.read')
  listForFinance(@Query() query: FinanceQuotationListQueryDto) {
    const state = query.state && ['returned', 'accepted', 'all'].includes(query.state) ? query.state : 'waiting';
    return this.quotationService.listForFinance(state);
  }

  @Get('to-verify')
  @RequirePermissions(VERIFY_QUOTATION_PERMISSION)
  listForHead(@Query() query: HeadCheckListQueryDto) {
    return this.quotationService.listForHead(query.state ?? 'PENDING');
  }

  /** The quotations of the leads this person works on, with the Sales Head's answer. */
  @Get('mine')
  @RequirePermissions('quotation.create')
  listMine(@Query() query: HeadCheckListQueryDto, @CurrentUser() user: any) {
    return this.quotationService.listMine(user.id, query.state);
  }

  @Post(':id/verify')
  @RequirePermissions(VERIFY_QUOTATION_PERMISSION)
  verify(@Param('id') id: string, @Body() dto: VerifyQuotationDto, @CurrentUser() user: any) {
    return this.quotationService.verify(id, dto.version, user);
  }

  @Post(':id/reject')
  @RequirePermissions(VERIFY_QUOTATION_PERMISSION)
  reject(@Param('id') id: string, @Body() dto: RejectQuotationDto, @CurrentUser() user: any) {
    return this.quotationService.reject(id, dto.version, dto.reason, user);
  }

  @Post(':id/edit')
  @RequirePermissions('quotation.create')
  edit(@Param('id') id: string, @Body() dto: EditQuotationDto, @CurrentUser() user: any) {
    return this.quotationService.edit(id, dto, user);
  }

  @Get('student/:studentId/builder')
  @RequirePermissions('quotation.create')
  builder(@Param('studentId') studentId: string, @CurrentUser() user: any) {
    return this.quotationService.builderFor(studentId, user);
  }

  /** What this child and the brothers and sisters were quoted before. Staff only. */
  @Get('student/:studentId/rates')
  @RequirePermissions('quotation.create')
  knownRates(@Param('studentId') studentId: string, @Query() query: KnownRatesQueryDto, @CurrentUser() user: any) {
    return this.quotationService.knownRates(studentId, query, user);
  }

  @Get('student/:studentId')
  @RequirePermissions('quotation.read')
  getStudentQuotations(@Param('studentId') studentId: string, @CurrentUser() user: any) {
    return this.quotationService.getQuotationsByStudent(studentId, user);
  }

  @Post('preview')
  @RequirePermissions('quotation.create')
  previewQuotation(@Body() dto: GenerateQuotationDto, @CurrentUser() user: any) {
    return this.quotationService.previewQuotation(dto, user);
  }

  @Post('generate')
  @RequirePermissions('quotation.create')
  generateQuotation(@Body() dto: GenerateQuotationDto, @CurrentUser() user: any) {
    return this.quotationService.generateQuotation(dto, user);
  }

  @Post(':id/send-to-finance')
  @RequirePermissions('quotation.create')
  sendToFinance(@Param('id') id: string, @Body() dto: SendQuotationPaymentDto, @CurrentUser() user: any) {
    return this.quotationService.sendToFinance(id, dto, user);
  }

  @Post(':id/withdraw')
  @RequirePermissions('quotation.create')
  withdraw(@Param('id') id: string, @Body() dto: WithdrawQuotationDto, @CurrentUser() user: any) {
    return this.quotationService.withdraw(id, dto.reason, user);
  }

  @Get(':id/pdf')
  async downloadPdf(@Param('id') id: string, @CurrentUser() user: any, @Res() res: Response) {
    const quotation = await this.prisma.quotation.findUnique({
      where: { id },
      include: { lead: true, lineItems: true },
    });
    if (!quotation) throw new NotFoundException('Quotation not found');

    // Finance opens any quotation Sales sent. Everyone else needs quotation.read and must work on the student
    // (lead owner, lead.read-all, or the assigned Mentor); outside Sales only sent quotations open.
    const financeReader = !!quotation.sentToFinanceAt && (await this.authzService.hasPermissions(user.id, ['quotation.finance.read']));
    if (!financeReader) {
      if (!(await this.authzService.hasPermissions(user.id, ['quotation.read']))) {
        throw new ForbiddenException('You do not have permission to download this quotation');
      }
      await this.quotationService.assertCanWorkOnStudent(
        this.prisma,
        { id: quotation.studentId, lead: quotation.lead },
        user,
        'You do not have permission to download this quotation',
      );
      if (!quotation.sentToFinanceAt && !(await this.quotationService.canSeeAllQuotations(user.id))) {
        throw new NotFoundException('Quotation not found');
      }
    }

    // No copy leaves the system before the Sales Head approves it (owner decision 2026-12-31).
    if (needsHead(quotation)) throw new ConflictException('The Sales Head must verify this quotation before it can be downloaded.');

    const buffer = await this.pdfService.generateQuotationPdf(quotation);
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${quotation.quotationNumber}.pdf"`);
    res.setHeader('Content-Length', buffer.length);
    
    res.end(buffer);
  }
}
