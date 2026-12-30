-- Sales may enrol a student before any payment (owner decision 2026-12-30). Such a student gets 3 hours of classes,
-- then classes pause until Finance verifies a payment. Empty for everyone enrolled by a payment, and for every student
-- already enrolled, so nobody's classes stop because of this change.
ALTER TABLE "enrollment_handovers" ADD COLUMN "enrolled_unpaid_at" TIMESTAMP(3);
