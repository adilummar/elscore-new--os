-- A subject the Mentor removes after handover is marked, not deleted, so its demos, quotations and history keep their subject.
ALTER TABLE "requirements" ADD COLUMN "removed_at" TIMESTAMP(3);
ALTER TABLE "requirements" ADD COLUMN "removed_by_user_id" TEXT;
ALTER TABLE "requirements" ADD COLUMN "removed_reason" TEXT;
