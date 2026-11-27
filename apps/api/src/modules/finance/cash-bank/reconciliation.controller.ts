import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser, RequestUser } from '../../../common/auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';

import {
  AdjustLineDto,
  ConfirmMatchesDto,
  FlagLineDto,
  ImportStatementDto,
  ListStatementsQueryDto,
  ParseCsvDto,
  RecordMissingDto,
  ReturnStatementDto,
  SuggestionsQueryDto,
} from './dto/cash-bank.dto';
import { ReconciliationService } from './reconciliation.service';

@ApiTags('finance-reconciliation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Post('statements/parse-csv')
  @RequirePermissions('finance.reconciliation.manage')
  @ApiOperation({ summary: 'Preview a bank CSV export as statement lines; saves nothing' })
  parseCsv(@Body() dto: ParseCsvDto) {
    return this.reconciliation.parseCsv(dto.csv);
  }

  @Get('statements')
  @RequirePermissions('finance.account.read')
  @ApiOperation({ summary: 'Statements across all accounts, optionally by status' })
  listAll(@Query() query: ListStatementsQueryDto) {
    return this.reconciliation.listAll(query.status);
  }

  @Get('accounts/:accountId/statements')
  @RequirePermissions('finance.account.read')
  list(@Param('accountId') accountId: string, @Query() query: ListStatementsQueryDto) {
    return this.reconciliation.listStatements(accountId, query.status);
  }

  @Post('accounts/:accountId/statements')
  @RequirePermissions('finance.reconciliation.manage')
  @ApiOperation({ summary: 'Import a bank statement (lines must add up to its balances)' })
  import(@Param('accountId') accountId: string, @Body() dto: ImportStatementDto, @CurrentUser() user: RequestUser) {
    return this.reconciliation.importStatement(accountId, dto, user.id);
  }

  @Get('statements/:id')
  @RequirePermissions('finance.account.read')
  @ApiOperation({ summary: 'Statement with lines and the live reconciliation summary' })
  get(@Param('id') id: string) {
    return this.reconciliation.getStatement(id);
  }

  @Get('statements/:id/suggestions')
  @RequirePermissions('finance.reconciliation.manage')
  @ApiOperation({ summary: 'Suggested matches (amount, date, reference). Nothing is applied.' })
  suggestions(@Param('id') id: string, @Query() query: SuggestionsQueryDto) {
    return this.reconciliation.suggestions(id, query.windowDays);
  }

  @Post('statements/:id/matches')
  @RequirePermissions('finance.reconciliation.manage')
  @ApiOperation({ summary: 'Confirm matches between statement lines and ledger entries' })
  confirmMatches(@Param('id') id: string, @Body() dto: ConfirmMatchesDto, @CurrentUser() user: RequestUser) {
    return this.reconciliation.confirmMatches(id, dto, user.id);
  }

  @Post('statement-lines/:lineId/unmatch')
  @RequirePermissions('finance.reconciliation.manage')
  unmatch(@Param('lineId') lineId: string, @CurrentUser() user: RequestUser) {
    return this.reconciliation.unmatch(lineId, user.id);
  }

  @Post('statement-lines/:lineId/flag')
  @RequirePermissions('finance.reconciliation.manage')
  @ApiOperation({ summary: 'Flag a line whose amount, date or reference needs investigation' })
  flag(@Param('lineId') lineId: string, @Body() dto: FlagLineDto, @CurrentUser() user: RequestUser) {
    return this.reconciliation.flagDifference(lineId, dto, user.id);
  }

  @Post('statement-lines/:lineId/record-missing')
  @RequirePermissions('finance.reconciliation.manage', 'finance.ledger.post')
  @ApiOperation({ summary: 'Bank shows a valid item the system never recorded: record it and match it' })
  recordMissing(@Param('lineId') lineId: string, @Body() dto: RecordMissingDto, @CurrentUser() user: RequestUser) {
    return this.reconciliation.recordMissing(lineId, dto, user.id);
  }

  @Post('statement-lines/:lineId/adjust')
  @RequirePermissions('finance.reconciliation.manage', 'finance.ledger.reverse')
  @ApiOperation({ summary: 'Approved adjustment / write-off for an unexplained line (manager)' })
  adjust(@Param('lineId') lineId: string, @Body() dto: AdjustLineDto, @CurrentUser() user: RequestUser) {
    return this.reconciliation.adjustLine(lineId, dto, user.id);
  }

  @Post('statements/:id/submit')
  @RequirePermissions('finance.reconciliation.manage')
  @ApiOperation({ summary: 'Submit a fully matched, balanced statement for manager review' })
  submit(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.reconciliation.submit(id, user.id);
  }

  @Post('statements/:id/return')
  @RequirePermissions('finance.reconciliation.approve')
  returnToPreparer(@Param('id') id: string, @Body() dto: ReturnStatementDto, @CurrentUser() user: RequestUser) {
    return this.reconciliation.returnToPreparer(id, dto, user.id);
  }

  @Post('statements/:id/approve')
  @RequirePermissions('finance.reconciliation.approve')
  @ApiOperation({ summary: 'Close the period (different person from the preparer); locks it against new postings' })
  approve(@Param('id') id: string, @CurrentUser() user: RequestUser) {
    return this.reconciliation.approve(id, user.id);
  }
}
