-- CreateEnum
CREATE TYPE "UnbilledStatus" AS ENUM ('OPEN', 'BILLED', 'CLOSED');
-- CreateEnum
CREATE TYPE "CollectionNoteType" AS ENUM ('ASSIGNMENT', 'CONTACT');
-- CreateEnum
CREATE TYPE "ContactOutcome" AS ENUM ('PROMISED_TO_PAY', 'PAY_LATER', 'NO_ANSWER', 'DISPUTED', 'PAID', 'OTHER');
-- CreateEnum
CREATE TYPE "HoursBalanceState" AS ENUM ('POSITIVE', 'ZERO', 'NEGATIVE');
-- CreateTable
CREATE TABLE "unbilled_outstanding" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "Currency" NOT NULL,
    "reason" TEXT NOT NULL,
    "responsible_department" "BillSourceDepartment" NOT NULL,
    "identified_at" DATE NOT NULL,
    "status" "UnbilledStatus" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMP(3),
    "close_reason" TEXT,
    "billed_invoice_id" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "unbilled_outstanding_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "collection_follow_ups" (
    "id" TEXT NOT NULL,
    "invoice_id" TEXT,
    "unbilled_id" TEXT,
    "type" "CollectionNoteType" NOT NULL,
    "assigned_user_id" TEXT,
    "assigned_department" "BillSourceDepartment",
    "outcome" "ContactOutcome",
    "notes" TEXT,
    "next_follow_up_date" DATE,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "collection_follow_ups_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "hour_exceptions" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "hours" DECIMAL(8,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "hour_exceptions_pkey" PRIMARY KEY ("id")
);
-- CreateTable
CREATE TABLE "student_hours_alert_state" (
    "student_id" TEXT NOT NULL,
    "balance_state" "HoursBalanceState" NOT NULL,
    "missing_bill_alerted" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "student_hours_alert_state_pkey" PRIMARY KEY ("student_id")
);
-- CreateIndex
CREATE UNIQUE INDEX "unbilled_outstanding_business_id_key" ON "unbilled_outstanding"("business_id");
-- CreateIndex
CREATE INDEX "unbilled_outstanding_status_identified_at_idx" ON "unbilled_outstanding"("status", "identified_at");
-- CreateIndex
CREATE INDEX "unbilled_outstanding_student_id_idx" ON "unbilled_outstanding"("student_id");
-- CreateIndex
CREATE INDEX "collection_follow_ups_invoice_id_created_at_idx" ON "collection_follow_ups"("invoice_id", "created_at");
-- CreateIndex
CREATE INDEX "collection_follow_ups_unbilled_id_created_at_idx" ON "collection_follow_ups"("unbilled_id", "created_at");
-- CreateIndex
CREATE INDEX "collection_follow_ups_assigned_user_id_idx" ON "collection_follow_ups"("assigned_user_id");
-- CreateIndex
CREATE INDEX "hour_exceptions_student_id_idx" ON "hour_exceptions"("student_id");
-- AddForeignKey
ALTER TABLE "unbilled_outstanding" ADD CONSTRAINT "unbilled_outstanding_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "collection_follow_ups" ADD CONSTRAINT "collection_follow_ups_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "collection_follow_ups" ADD CONSTRAINT "collection_follow_ups_unbilled_id_fkey" FOREIGN KEY ("unbilled_id") REFERENCES "unbilled_outstanding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "hour_exceptions" ADD CONSTRAINT "hour_exceptions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "student_hours_alert_state" ADD CONSTRAINT "student_hours_alert_state_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Receivables and student hours: integrity rules Prisma cannot express
ALTER TABLE "unbilled_outstanding" ADD CONSTRAINT "unbilled_outstanding_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "hour_exceptions" ADD CONSTRAINT "hour_exceptions_hours_positive" CHECK ("hours" > 0);
ALTER TABLE "collection_follow_ups" ADD CONSTRAINT "collection_follow_ups_one_target"
  CHECK (("invoice_id" IS NOT NULL) <> ("unbilled_id" IS NOT NULL));
ALTER TABLE "collection_follow_ups" ADD CONSTRAINT "collection_follow_ups_shape"
  CHECK (
    ("type" = 'ASSIGNMENT' AND ("assigned_user_id" IS NOT NULL OR "assigned_department" IS NOT NULL))
    OR ("type" = 'CONTACT' AND "outcome" IS NOT NULL)
  );

-- The follow-up log and hour exceptions are history: no edits, no deletes.
CREATE OR REPLACE FUNCTION finance_guard_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; add a new row instead', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER collection_follow_ups_append_only BEFORE UPDATE OR DELETE ON "collection_follow_ups"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_append_only();
CREATE TRIGGER hour_exceptions_append_only BEFORE UPDATE OR DELETE ON "hour_exceptions"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_append_only();
CREATE TRIGGER unbilled_outstanding_no_delete BEFORE DELETE ON "unbilled_outstanding"
  FOR EACH ROW EXECUTE FUNCTION finance_guard_immutable();

INSERT INTO "sequences" ("entity_type", "next_number", "prefix", "padding") VALUES
  ('UBO', 1, 'UBO', 4)
ON CONFLICT ("entity_type") DO NOTHING;
