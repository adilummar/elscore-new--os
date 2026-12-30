-- Leads left on Demo Booked although every demo was cancelled or missed, from before 2026-12-28, when cancelling
-- started to move the lead back to Interested. The change is written to the lead's timeline, under the person who
-- closed the last demo (or who created the lead, when that was not recorded).
WITH stuck AS (
  SELECT l."id", l."created_by_user_id"
  FROM "leads" l
  WHERE l."status" = 'DEMO_BOOKED'
    AND EXISTS (SELECT 1 FROM "demos" d JOIN "students" s ON s."id" = d."student_id" WHERE s."lead_id" = l."id")
    AND NOT EXISTS (
      SELECT 1 FROM "demos" d JOIN "students" s ON s."id" = d."student_id"
      WHERE s."lead_id" = l."id" AND d."status" NOT IN ('CANCELLED', 'NO_SHOW')
    )
), moved AS (
  UPDATE "leads" l SET "status" = 'INTERESTED', "updated_at" = CURRENT_TIMESTAMP
  FROM stuck WHERE l."id" = stuck."id"
  RETURNING l."id"
)
INSERT INTO "lead_status_history" ("id", "lead_id", "old_status", "new_status", "reason", "changed_by_user_id", "changed_at")
SELECT gen_random_uuid()::text, stuck."id", 'DEMO_BOOKED', 'INTERESTED', 'Every demo was cancelled or missed',
  COALESCE((
    SELECT h."changed_by_user_id"
    FROM "demo_operational_stage_history" h
    JOIN "demo_bookings" b ON b."id" = h."booking_id"
    JOIN "students" s ON s."id" = b."student_id"
    WHERE s."lead_id" = stuck."id" AND h."new_stage" = 'CANCELLED' AND h."changed_by_user_id" IS NOT NULL
    ORDER BY h."changed_at" DESC LIMIT 1
  ), stuck."created_by_user_id"),
  CURRENT_TIMESTAMP
FROM stuck JOIN moved ON moved."id" = stuck."id";
