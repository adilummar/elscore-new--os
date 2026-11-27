import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import { AccountService } from './account.service';
import {
  CreateAccountDto,
  CreateTransferDto,
  DeactivateAccountDto,
  ListAccountsQueryDto,
  ListEntriesQueryDto,
  ListTransfersQueryDto,
  PostDirectEntryDto,
  ReverseEntryDto,
  SetExchangeRateDto,
  SummaryQueryDto,
  UpdateAccountDto,
} from './dto/cash-bank.dto';
import { ExchangeRateService } from './exchange-rate.service';
import { TransferService } from './transfer.service';

@ApiTags('finance-cash-bank')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance')
export class CashBankController {
  constructor(
    private readonly accounts: AccountService,
    private readonly transfers: TransferService,
    private readonly rates: ExchangeRateService,
  ) {}

  // ── Accounts ────────────────────────────────────────────────────────────────

  @Get('accounts/summary')
  @RequirePermissions('finance.account.read')
  @ApiOperation({ summary: 'Balances per currency, optionally consolidated into a reporting currency' })
  summary(@Query() query: SummaryQueryDto) {
    return this.accounts.summary(query);
  }

  @Get('accounts')
  @RequirePermissions('finance.account.read')
  @ApiOperation({ summary: 'List bank and cash accounts with calculated balances' })
  list(@Query() query: ListAccountsQueryDto) {
    return this.accounts.list(query);
  }

  @Post('accounts')
  @RequirePermissions('finance.account.manage')
  @ApiOperation({ summary: 'Create a bank or cash account' })
  create(@Body() dto: CreateAccountDto, @CurrentUser() user: RequestUser) {
    return this.accounts.create(dto, user.id);
  }

  @Get('accounts/:id')
  @RequirePermissions('finance.account.read')
  get(@Param('id') id: string) {
    return this.accounts.get(id);
  }

  @Patch('accounts/:id')
  @RequirePermissions('finance.account.manage')
  @ApiOperation({ summary: 'Rename or edit descriptive details (currency and type are fixed)' })
  update(@Param('id') id: string, @Body() dto: UpdateAccountDto, @CurrentUser() user: RequestUser) {
    return this.accounts.update(id, dto, user.id);
  }

  @Post('accounts/:id/deactivate')
  @RequirePermissions('finance.account.close')
  @ApiOperation({ summary: 'Close an account; records the final balance and keeps history' })
  deactivate(@Param('id') id: string, @Body() dto: DeactivateAccountDto, @CurrentUser() user: RequestUser) {
    return this.accounts.deactivate(id, dto, user.id);
  }

  @Post('accounts/:id/reactivate')
  @RequirePermissions('finance.account.close')
  reactivate(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.accounts.reactivate(id, user.id);
  }

  // ── Ledger ──────────────────────────────────────────────────────────────────

  @Get('accounts/:id/entries')
  @RequirePermissions('finance.account.read')
  @ApiOperation({ summary: 'Ledger entries for an account (newest first)' })
  entries(@Param('id') id: string, @Query() query: ListEntriesQueryDto) {
    return this.accounts.listEntries(id, query);
  }

  @Post('accounts/:id/entries')
  @RequirePermissions('finance.ledger.post')
  @ApiOperation({ summary: 'Record a direct bank/cash item not created by another module' })
  postDirect(@Param('id') id: string, @Body() dto: PostDirectEntryDto, @CurrentUser() user: RequestUser) {
    return this.accounts.postDirect(id, dto, user.id);
  }

  @Post('ledger/:entryId/reverse')
  @RequirePermissions('finance.ledger.reverse')
  @ApiOperation({ summary: 'Reverse a direct or adjustment entry with a reason' })
  reverse(@Param('entryId') entryId: string, @Body() dto: ReverseEntryDto, @CurrentUser() user: RequestUser) {
    return this.accounts.reverseDirect(entryId, dto, user.id);
  }

  // ── Transfers ───────────────────────────────────────────────────────────────

  @Get('transfers')
  @RequirePermissions('finance.account.read')
  listTransfers(@Query() query: ListTransfersQueryDto) {
    return this.transfers.list(query);
  }

  @Post('transfers')
  @RequirePermissions('finance.transfer.create')
  @ApiOperation({ summary: 'Prepare an internal transfer (pending until confirmed)' })
  createTransfer(@Body() dto: CreateTransferDto, @CurrentUser() user: RequestUser) {
    return this.transfers.create(dto, user.id);
  }

  @Post('transfers/:id/approve')
  @RequirePermissions('finance.transfer.approve')
  @ApiOperation({ summary: 'Approve a transfer (must be a different user from the creator)' })
  approveTransfer(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.transfers.approve(id, user.id);
  }

  @Post('transfers/:id/confirm')
  @RequirePermissions('finance.transfer.create')
  @ApiOperation({ summary: 'Confirm a transfer: posts both account movements together' })
  confirmTransfer(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.transfers.confirm(id, user.id);
  }

  @Post('transfers/:id/cancel')
  @RequirePermissions('finance.transfer.create')
  cancelTransfer(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.transfers.cancel(id, user.id);
  }

  // ── Exchange rates ──────────────────────────────────────────────────────────

  @Get('exchange-rates')
  @RequirePermissions('finance.account.read')
  listRates() {
    return this.rates.list();
  }

  @Post('exchange-rates')
  @RequirePermissions('finance.exchange-rate.manage')
  @ApiOperation({ summary: 'Record the exchange rate for a date' })
  setRate(@Body() dto: SetExchangeRateDto, @CurrentUser() user: RequestUser) {
    return this.rates.set(dto, user.id);
  }
}
