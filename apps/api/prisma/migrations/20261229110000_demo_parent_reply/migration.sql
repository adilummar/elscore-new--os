-- What the parent said when they have not confirmed the demo: NO_ANSWER, NEW_TIME or NOT_COMING.
ALTER TABLE "demo_bookings" ADD COLUMN "parent_reply" TEXT;
ALTER TABLE "demo_bookings" ADD COLUMN "parent_reply_note" TEXT;
ALTER TABLE "demo_bookings" ADD COLUMN "parent_reply_at" TIMESTAMP(3);
ALTER TABLE "demo_bookings" ADD COLUMN "parent_reply_by" TEXT;
