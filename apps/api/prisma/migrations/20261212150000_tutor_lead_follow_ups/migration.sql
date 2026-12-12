-- Tutor HR: follow-ups for candidates, like Sales follow-ups.
-- CreateEnum
CREATE TYPE "TutorFollowUpStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "tutor_lead_follow_ups" (
    "id" TEXT NOT NULL,
    "tutor_lead_id" TEXT NOT NULL,
    "assigned_to_user_id" TEXT NOT NULL,
    "created_by_user_id" TEXT NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "purpose" TEXT,
    "status" "TutorFollowUpStatus" NOT NULL DEFAULT 'SCHEDULED',
    "outcome" TEXT,
    "completed_at" TIMESTAMP(3),
    "completed_by_user_id" TEXT,
    "reminder_sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tutor_lead_follow_ups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tutor_lead_follow_up_history" (
    "id" TEXT NOT NULL,
    "follow_up_id" TEXT NOT NULL,
    "previous_scheduled_at" TIMESTAMP(3) NOT NULL,
    "new_scheduled_at" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "changed_by_user_id" TEXT NOT NULL,
    "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tutor_lead_follow_up_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tutor_lead_follow_ups_tutor_lead_id_status_idx" ON "tutor_lead_follow_ups"("tutor_lead_id", "status");

-- CreateIndex
CREATE INDEX "tutor_lead_follow_ups_status_scheduled_at_idx" ON "tutor_lead_follow_ups"("status", "scheduled_at");

-- CreateIndex
CREATE INDEX "tutor_lead_follow_ups_assigned_to_user_id_status_scheduled__idx" ON "tutor_lead_follow_ups"("assigned_to_user_id", "status", "scheduled_at");

-- CreateIndex
CREATE INDEX "tutor_lead_follow_up_history_follow_up_id_idx" ON "tutor_lead_follow_up_history"("follow_up_id");

-- AddForeignKey
ALTER TABLE "tutor_lead_follow_ups" ADD CONSTRAINT "tutor_lead_follow_ups_tutor_lead_id_fkey" FOREIGN KEY ("tutor_lead_id") REFERENCES "tutor_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_lead_follow_ups" ADD CONSTRAINT "tutor_lead_follow_ups_assigned_to_user_id_fkey" FOREIGN KEY ("assigned_to_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_lead_follow_ups" ADD CONSTRAINT "tutor_lead_follow_ups_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_lead_follow_ups" ADD CONSTRAINT "tutor_lead_follow_ups_completed_by_user_id_fkey" FOREIGN KEY ("completed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_lead_follow_up_history" ADD CONSTRAINT "tutor_lead_follow_up_history_follow_up_id_fkey" FOREIGN KEY ("follow_up_id") REFERENCES "tutor_lead_follow_ups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tutor_lead_follow_up_history" ADD CONSTRAINT "tutor_lead_follow_up_history_changed_by_user_id_fkey" FOREIGN KEY ("changed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Carry over follow-up times already written on calls: for each candidate still in
-- Processing, the follow-up on their latest call becomes an open follow-up, if it is
-- not more than 14 days old. Assigned to whoever logged that call.
INSERT INTO "tutor_lead_follow_ups" ("id", "tutor_lead_id", "assigned_to_user_id", "created_by_user_id", "scheduled_at", "purpose", "status", "created_at", "updated_at")
SELECT gen_random_uuid()::text, c."tutor_lead_id", c."caller_user_id", c."caller_user_id", c."follow_up_at",
       'Follow-up from the call on ' || to_char(c."called_at" AT TIME ZONE 'Asia/Dubai', 'DD/MM/YYYY'), 'SCHEDULED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON ("tutor_lead_id") * FROM "tutor_lead_calls" ORDER BY "tutor_lead_id", "called_at" DESC
) c
JOIN "tutor_leads" l ON l."id" = c."tutor_lead_id"
WHERE c."follow_up_at" IS NOT NULL
  AND c."follow_up_at" >= CURRENT_TIMESTAMP - INTERVAL '14 days'
  AND l."deleted_at" IS NULL
  AND l."lead_status" = 'PROCESSING'
  AND (l."decision" IS NULL OR l."decision" NOT IN ('REJECTED', 'NOT_INTERESTED', 'HIRED'));
