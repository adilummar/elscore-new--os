import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { JwtAuthGuard } from '../../../common/auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequirePermissions } from '../../../common/rbac/require-permissions.decorator';
import { businessTodayIso } from '../business-day';

import { DrilldownQueryDto, ReportQueryDto, TransactionsQueryDto } from './dto/reports.dto';
import { ReportsService } from './reports.service';
import { TransactionsService } from './transactions.service';

@ApiTags('finance-reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('finance/reports')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly transactions: TransactionsService,
  ) {}

  @Get('overview')
  @RequirePermissions('finance.report.read')
  @ApiOperation({ summary: 'Income, expenses, receivables, people cost and cash for a period' })
  overview(@Query() query: ReportQueryDto) {
    return this.reports.overview(query);
  }

  @Get('dashboard')
  @RequirePermissions('finance.dashboard.read')
  @ApiOperation({ summary: 'Finance Home: period totals, current position and pending work' })
  dashboard(@Query() query: ReportQueryDto) {
    return this.reports.dashboard(query);
  }

  @Get('transactions')
  @RequirePermissions('finance.dashboard.read')
  @ApiOperation({ summary: 'Finance Home list: records filtered by type, status, period, department and account' })
  transactionList(@Query() query: TransactionsQueryDto) {
    return this.transactions.list(query);
  }

  @Get('records')
  @RequirePermissions('finance.report.read')
  @ApiOperation({ summary: 'The source records behind a report figure' })
  records(@Query() query: DrilldownQueryDto) {
    return this.reports.drilldown(query);
  }

  @Get('exceptions')
  @RequirePermissions('finance.report.read')
  @ApiOperation({ summary: 'Data checks: missing, inconsistent or unusual records to correct in their source module' })
  exceptions(@Query() query: ReportQueryDto) {
    return this.reports.exceptions(query);
  }

  @Get('export/months')
  @RequirePermissions('finance.report.read')
  @ApiOperation({ summary: 'Month-by-month figures as CSV' })
  async exportMonths(@Query() query: ReportQueryDto, @Res() res: Response) {
    send(res, await this.reports.monthsCsv(query), 'finance-months');
  }

  @Get('export/records')
  @RequirePermissions('finance.report.read')
  @ApiOperation({ summary: 'The records behind a figure as CSV (up to 5,000)' })
  async exportRecords(@Query() query: DrilldownQueryDto, @Res() res: Response) {
    send(res, await this.reports.recordsCsv(query), `finance-${query.kind ?? 'income'}`);
  }
}

function send(res: Response, csv: string, name: string) {
  const body = Buffer.from(`\uFEFF${csv}`, 'utf8');
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${name}-${businessTodayIso()}.csv"`,
    'Content-Length': body.length,
  });
  res.end(body);
}
