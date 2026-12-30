-- Working hours for the Delayed Contact list, edited in Settings by the CEO and HR. No row means the standard 9 AM to 5 PM.
CREATE TABLE "contact_working_hours" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "start_time" TEXT NOT NULL,
    "end_time" TEXT NOT NULL,
    "working_days" INTEGER[],
    "updated_by_user_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contact_working_hours_pkey" PRIMARY KEY ("id")
);
