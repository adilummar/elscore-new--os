import { Module } from '@nestjs/common';

import { AuditModule } from '../../common/audit/audit.module';
import { IdGeneratorModule } from '../../common/id-generator/id-generator.module';
import { PrismaModule } from '../../common/prisma/prisma.module';

import { AccountService } from './cash-bank/account.service';
import { CashBankController } from './cash-bank/cash-bank.controller';
import { ExchangeRateService } from './cash-bank/exchange-rate.service';
import { LedgerService } from './cash-bank/ledger.service';
import { ReconciliationController } from './cash-bank/reconciliation.controller';
import { ReconciliationService } from './cash-bank/reconciliation.service';
import { TransferService } from './cash-bank/transfer.service';
import { BillService } from './income/bill.service';
import { IncomeController } from './income/income.controller';
import { PaymentVerificationService } from './income/payment-verification.service';
import { InvoiceController } from './invoice.controller';
import { InvoiceService } from './invoice.service';
import { PaymentController } from './payment.controller';
import { PaymentService } from './payment.service';
import { DirectoryService } from './receivables/directory.service';
import { ReceivablesController } from './receivables/receivables.controller';
import { ReceivablesService } from './receivables/receivables.service';
import { StudentAccountsService } from './receivables/student-accounts.service';

@Module({
  imports: [PrismaModule, IdGeneratorModule, AuditModule],
  controllers: [InvoiceController, PaymentController, CashBankController, ReconciliationController, IncomeController, ReceivablesController],
  providers: [
    InvoiceService,
    PaymentService,
    LedgerService,
    AccountService,
    TransferService,
    ExchangeRateService,
    ReconciliationService,
    BillService,
    PaymentVerificationService,
    DirectoryService,
    ReceivablesService,
    StudentAccountsService,
  ],
  // LedgerService is exported so Income, Expense, Payroll and Tutor Payment modules post through it.
  exports: [InvoiceService, PaymentService, LedgerService, ExchangeRateService],
})
export class FinanceModule {}
