-- Owner decision 2026-12-30: a separate INR price list, and separate AED and INR sales targets.
-- Every existing price, target and credit is in AED, so AED is the default.

ALTER TABLE "pricing_slabs" ADD COLUMN "currency" "Currency" NOT NULL DEFAULT 'AED';
ALTER TABLE "exceptional_subject_rates" ADD COLUMN "currency" "Currency" NOT NULL DEFAULT 'AED';

DROP INDEX "exceptional_subject_rates_active_subject_all_grades_key";
DROP INDEX "exceptional_subject_rates_active_subject_grade_key";
CREATE UNIQUE INDEX "exceptional_subject_rates_active_subject_all_grades_key"
  ON "exceptional_subject_rates"("subject_id", "currency") WHERE "grade_id" IS NULL AND "is_active";
CREATE UNIQUE INDEX "exceptional_subject_rates_active_subject_grade_key"
  ON "exceptional_subject_rates"("subject_id", "grade_id", "currency") WHERE "grade_id" IS NOT NULL AND "is_active";

ALTER TABLE "sales_targets" ADD COLUMN "target_value_inr" DECIMAL(12,2);
ALTER TABLE "team_sales_targets" ADD COLUMN "target_value_inr" DECIMAL(12,2);
ALTER TABLE "sales_target_history" ADD COLUMN "previous_value_inr" DECIMAL(12,2);
ALTER TABLE "sales_target_history" ADD COLUMN "new_value_inr" DECIMAL(12,2);

ALTER TABLE "target_credit_ledger" ADD COLUMN "currency" "Currency" NOT NULL DEFAULT 'AED';
-- A rupee payment credited before the credit had a currency.
UPDATE "target_credit_ledger" t SET "currency" = i."currency" FROM "invoices" i WHERE i."id" = t."invoice_id" AND i."currency" <> 'AED';

-- 20261229180000_target_credit_aed_only removed the rupee credits, because targets were in AED only.
-- Rupee payments that still stand get their credit back, in rupees, by the usual rule: the registration fee is paid first and does not count.
INSERT INTO "target_credit_ledger" ("id", "sales_owner_id", "lead_id", "student_id", "invoice_id", "collection_id", "amount", "currency", "transaction_type", "timestamp")
SELECT gen_random_uuid()::text, p."sales_owner_id", p."lead_id", p."student_id", p."invoice_id", p."id",
       LEAST(GREATEST(p."paid" - p."fee", 0), p."total" - p."fee") - LEAST(GREATEST(p."paid" - p."amount" - p."fee", 0), p."total" - p."fee"),
       p."currency", 'PAYMENT', p."created_at"
FROM (
  SELECT c."id", c."invoice_id", c."student_id", c."amount", c."currency", c."created_at", i."total",
         l."id" AS "lead_id", l."assigned_to_user_id" AS "sales_owner_id",
         SUM(c."amount") OVER (PARTITION BY c."invoice_id" ORDER BY c."created_at", c."id") AS "paid",
         COALESCE((SELECT SUM(li."total_amount") FROM "invoice_line_items" li WHERE li."invoice_id" = i."id" AND li."type"::text = 'REGISTRATION_FEE'), 0) AS "fee"
  FROM "collections" c
  JOIN "invoices" i ON i."id" = c."invoice_id"
  JOIN "students" s ON s."id" = c."student_id"
  JOIN "leads" l ON l."id" = s."lead_id"
  WHERE c."currency" = 'INR' AND c."status" = 'POSTED'
) p
WHERE p."sales_owner_id" IS NOT NULL
  AND LEAST(GREATEST(p."paid" - p."fee", 0), p."total" - p."fee") > LEAST(GREATEST(p."paid" - p."amount" - p."fee", 0), p."total" - p."fee")
  AND NOT EXISTS (SELECT 1 FROM "target_credit_ledger" t WHERE t."collection_id" = p."id");
