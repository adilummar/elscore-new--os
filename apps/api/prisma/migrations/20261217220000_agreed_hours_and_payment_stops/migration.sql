-- How the class hours were agreed with the parent. Existing rows keep their monthly hours and read as agreed per month.
CREATE TYPE "HoursPeriod" AS ENUM ('WEEKLY', 'BIWEEKLY', 'MONTHLY');
ALTER TABLE "requirements" ADD COLUMN "hours_period" "HoursPeriod" NOT NULL DEFAULT 'MONTHLY';

-- Stopping classes for unpaid students is off until someone turns it on.
ALTER TABLE "mentoring_settings" ADD COLUMN "stop_unpaid_classes" BOOLEAN NOT NULL DEFAULT false;

-- When a student's classes were stopped because the paid and extra classes were used up.
CREATE TABLE "mentoring_payment_stops" (
    "id" TEXT NOT NULL,
    "activation_id" TEXT NOT NULL,
    "open_key" TEXT,
    "paid_classes" INTEGER NOT NULL,
    "extra_classes" INTEGER NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mentoring_payment_stops_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "mentoring_payment_stops_open_key_key" ON "mentoring_payment_stops"("open_key");
CREATE INDEX "mentoring_payment_stops_activation_id_ended_at_idx" ON "mentoring_payment_stops"("activation_id", "ended_at");
ALTER TABLE "mentoring_payment_stops" ADD CONSTRAINT "mentoring_payment_stops_activation_id_fkey" FOREIGN KEY ("activation_id") REFERENCES "mentoring_activations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
