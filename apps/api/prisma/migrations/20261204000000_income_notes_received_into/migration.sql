-- Income Management: notes on a bill, and whether a submitted payment went to a bank or was taken as cash.
ALTER TABLE "invoices" ADD COLUMN "notes" TEXT;

ALTER TABLE "payment_submissions" ADD COLUMN "received_into" "FinanceAccountType";
