-- Tutor HR payable runs and the older employee payroll runs now send pay to Finance as expenses when they are
-- finalized. Finance checks and pays them from a cash or bank account, so the money reaches the ledger. Additive only.
ALTER TABLE "tutor_payable_items" ADD COLUMN "expense_id" TEXT;
CREATE INDEX "tutor_payable_items_expense_id_idx" ON "tutor_payable_items"("expense_id");
ALTER TABLE "tutor_payable_items" ADD CONSTRAINT "tutor_payable_items_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "employee_payroll_items" ADD COLUMN "expense_id" TEXT;
CREATE UNIQUE INDEX "employee_payroll_items_expense_id_key" ON "employee_payroll_items"("expense_id");
ALTER TABLE "employee_payroll_items" ADD CONSTRAINT "employee_payroll_items_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
