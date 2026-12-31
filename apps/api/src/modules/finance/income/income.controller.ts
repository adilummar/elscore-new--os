import { Body, Controller, Get, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import { renderBillPdf } from './bill-pdf.util';
import { BillService } from './bill.service';
import {
  CancelBillDto,
  CreateBillDto,
  ListBillsQueryDto,
  ListSubmissionsQueryDto,
  NextPaymentDto,
  PaymentAccountsQueryDto,
  ResubmitPaymentDto,
  ReverseCollectionDto,
  ReviewNoteDto,
  SubmitPaymentDto,
  UpdateBillDto,
  VerifyPaymentDto,
} from './dto/income.dto';
import { PaymentVerificationService } from './payment-verification.service';

/**
 * Income: bills (created by Sales or Academics), payment submissions, Finance verification, collections.
 *
 * Bill create / list / get have no single static permission because the right depends on the
 * department (finance.bill.create.sales, .academics, read.all ...). BillService works out what the
 * caller may see or create from their permissions and never returns anything outside that scope.
 */
@ApiTags('finance-income')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance')
export class IncomeController {
  constructor(
    private readonly bills: BillService,
    private readonly verification: PaymentVerificationService,
  ) {}

  // ── Bills ───────────────────────────────────────────────────────────────────

  @Post('bills')
  @ApiOperation({ summary: 'Create a bill (department-scoped by permission)' })
  createBill(@Body() dto: CreateBillDto, @CurrentUser() user: RequestUser) {
    return this.bills.create(dto, user.id);
  }

  @Get('students/:id/billable')
  @ApiOperation({ summary: 'One student you may bill (for opening the bill form from a student)' })
  billableStudent(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.bills.billableStudent(id, user.id);
  }

  @Get('students/:id/quotation-price')
  @ApiOperation({ summary: 'Monthly price per the latest quotation sent to Finance (for the bill form)' })
  quotationPrice(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.bills.quotationPriceFor(id, user.id);
  }

  @Get('students/:id/open-unbilled')
  @ApiOperation({ summary: 'Amounts recorded for this student that no bill covers yet (for the bill form)' })
  openUnbilled(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.bills.openUnbilled(id, user.id);
  }

  @Get('students/search')
  @ApiOperation({ summary: 'Students you may bill (for the bill form)' })
  searchStudents(@Query('q') q: string, @CurrentUser() user: RequestUser) {
    return this.bills.searchStudents(q ?? '', user.id);
  }

  @Get('bills')
  @ApiOperation({ summary: 'Bills you are allowed to see, with calculated payment status' })
  listBills(@Query() query: ListBillsQueryDto, @CurrentUser() user: RequestUser) {
    return this.bills.list(query, user.id);
  }

  @Get('bills/filter-options')
  @ApiOperation({ summary: 'Products and people to filter bills and payments by, within the bills you may see' })
  billFilterOptions(@CurrentUser() user: RequestUser) {
    return this.bills.filterOptions(user.id);
  }

  @Get('bills/:id')
  getBill(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.bills.get(id, user.id);
  }

  @Get('bills/:id/pdf')
  @ApiOperation({ summary: 'Download a bill as a PDF (same visibility rules as the bill)' })
  async billPdf(@Param('id') id: string, @CurrentUser() user: RequestUser, @Res() res: Response) {
    const bill = await this.bills.get(id, user.id);
    const buffer = await renderBillPdf(bill);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${bill.businessId}.pdf"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Patch('bills/:id')
  @RequirePermissions('finance.bill.update')
  @ApiOperation({ summary: 'Correct a bill (same Bill ID; needs a reason; kept in history)' })
  updateBill(@Param('id') id: string, @Body() dto: UpdateBillDto, @CurrentUser() user: RequestUser) {
    return this.bills.update(id, dto, user.id);
  }

  @Post('bills/:id/next-payment')
  @RequirePermissions('finance.submission.create')
  @ApiOperation({ summary: 'The day the parent pays the rest, or the day to call again' })
  nextPayment(@Param('id') id: string, @Body() dto: NextPaymentDto, @CurrentUser() user: RequestUser) {
    return this.bills.setNextPayment(id, dto, user.id);
  }

  @Post('bills/:id/cancel')
  @RequirePermissions('finance.bill.cancel')
  cancelBill(@Param('id') id: string, @Body() dto: CancelBillDto, @CurrentUser() user: RequestUser) {
    return this.bills.cancel(id, dto, user.id);
  }

  // ── Payment submissions ─────────────────────────────────────────────────────

  @Get('payment-accounts')
  @RequirePermissions('finance.submission.create')
  @ApiOperation({ summary: 'Names of the open accounts a parent can have paid into, for the payment form (no balances)' })
  paymentAccounts(@Query() query: PaymentAccountsQueryDto) {
    return this.verification.paymentAccounts(query.currency);
  }

  @Post('bills/:id/submissions')
  @RequirePermissions('finance.submission.create')
  @ApiOperation({ summary: 'Submit payment details and proof against a bill' })
  submit(@Param('id') id: string, @Body() dto: SubmitPaymentDto, @CurrentUser() user: RequestUser) {
    return this.verification.submit(id, dto, user.id);
  }

  @Post('submissions/:id/resubmit')
  @RequirePermissions('finance.submission.create')
  @ApiOperation({ summary: 'Correct a returned submission and send it back to Finance' })
  resubmit(@Param('id') id: string, @Body() dto: ResubmitPaymentDto, @CurrentUser() user: RequestUser) {
    return this.verification.resubmit(id, dto, user.id);
  }

  @Get('submissions')
  @RequirePermissions('finance.submission.read')
  @ApiOperation({ summary: 'Finance verification queue (defaults to pending)' })
  listSubmissions(@Query() query: ListSubmissionsQueryDto) {
    return this.verification.list(query);
  }

  @Post('submissions/:id/verify')
  @RequirePermissions('finance.submission.verify')
  @ApiOperation({ summary: 'Verify: creates the collection, posts the money, issues the receipt' })
  verify(@Param('id') id: string, @Body() dto: VerifyPaymentDto, @CurrentUser() user: RequestUser) {
    return this.verification.verify(id, dto, user.id);
  }

  @Post('submissions/:id/reject')
  @RequirePermissions('finance.submission.verify')
  reject(@Param('id') id: string, @Body() dto: ReviewNoteDto, @CurrentUser() user: RequestUser) {
    return this.verification.reject(id, dto.note, user.id);
  }

  @Post('submissions/:id/return')
  @RequirePermissions('finance.submission.verify')
  returnToSubmitter(@Param('id') id: string, @Body() dto: ReviewNoteDto, @CurrentUser() user: RequestUser) {
    return this.verification.returnToSubmitter(id, dto.note, user.id);
  }

  // ── Collections ─────────────────────────────────────────────────────────────

  @Post('collections/:id/reverse')
  @RequirePermissions('finance.collection.reverse')
  @ApiOperation({ summary: 'Reverse a verified collection (manager); keeps the history' })
  reverseCollection(@Param('id') id: string, @Body() dto: ReverseCollectionDto, @CurrentUser() user: RequestUser) {
    return this.verification.reverseCollection(id, dto, user.id);
  }
}
