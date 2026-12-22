import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../../common/audit/audit.module';
import { IdGeneratorModule } from '../../common/id-generator/id-generator.module';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { QUEUES } from '../../common/queue/queue.constants';
import { AttendanceModule } from '../attendance/attendance.module';

import { BorrowingController } from './borrowing/borrowing.controller';
import { BorrowingService } from './borrowing/borrowing.service';
import { AccountService } from './cash-bank/account.service';
import { CashBankController } from './cash-bank/cash-bank.controller';
import { ExchangeRateService } from './cash-bank/exchange-rate.service';
import { LedgerService } from './cash-bank/ledger.service';
import { ReconciliationController } from './cash-bank/reconciliation.controller';
import { ReconciliationService } from './cash-bank/reconciliation.service';
import { TransferService } from './cash-bank/transfer.service';
import { FinanceDocumentsController } from './documents/finance-documents.controller';
import { FinanceDocumentsService } from './documents/finance-documents.service';
import { ExpenseController } from './expenses/expense.controller';
import { ExpenseService } from './expenses/expense.service';
import { BillService } from './income/bill.service';
import { IncomeController } from './income/income.controller';
import { PaymentVerificationService } from './income/payment-verification.service';
import { ReceiptService } from './income/receipt.service';
import { ReceiptsController } from './income/receipts.controller';
import { InvoiceController } from './invoice.controller';
import { InvoiceService } from './invoice.service';
import { PayrollController } from './payroll/payroll.controller';
import { PayrollService } from './payroll/payroll.service';
import { DirectoryService } from './receivables/directory.service';
import { HoursAlertProcessor } from './receivables/hours-alert.processor';
import { FinanceHoursAlertScheduler, FinanceHoursAlertWorker } from './receivables/hours-alert.worker';
import { ReceivablesController } from './receivables/receivables.controller';
import { ReceivablesService } from './receivables/receivables.service';
import { StudentAccountsService } from './receivables/student-accounts.service';
import { RefundsController } from './refunds/refunds.controller';
import { RefundsService } from './refunds/refunds.service';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { TransactionsService } from './reports/transactions.service';
import { FinanceTeamController } from './team/team.controller';
import { FinanceTeamService } from './team/team.service';
import { TutorPaymentsController } from './tutor-payments/tutor-payments.controller';
import { TutorPaymentsService } from './tutor-payments/tutor-payments.service';

@Module({
  imports: [PrismaModule, IdGeneratorModule, AuditModule, AttendanceModule, BullModule.registerQueue({ name: QUEUES.FINANCE })],
  controllers: [InvoiceController, CashBankController, ReconciliationController, IncomeController, ReceiptsController, ReceivablesController, ExpenseController, TutorPaymentsController, PayrollController, ReportsController, RefundsController, FinanceDocumentsController, BorrowingController, FinanceTeamController],
  providers: [
    FinanceTeamService,
    InvoiceService,
    LedgerService,
    AccountService,
    TransferService,
    ExchangeRateService,
    ReconciliationService,
    BillService,
    ReceiptService,
    PaymentVerificationService,
    DirectoryService,
    ReceivablesService,
    StudentAccountsService,
    ExpenseService,
    TutorPaymentsService,
    PayrollService,
    ReportsService,
    TransactionsService,
    HoursAlertProcessor,
    FinanceHoursAlertWorker,
    FinanceHoursAlertScheduler,
    RefundsService,
    FinanceDocumentsService,
    BorrowingService,
  ],
  // LedgerService is exported so Income, Expense, Payroll and Tutor Payment modules post through it.
  exports: [InvoiceService, LedgerService, ExchangeRateService, ExpenseService, HoursAlertProcessor],
})
export class FinanceModule {}
