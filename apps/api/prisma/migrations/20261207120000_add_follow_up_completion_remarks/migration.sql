-- Keep the scheduling remarks intact; store completion notes separately.
ALTER TABLE "follow_ups" ADD COLUMN "completion_remarks" TEXT;

-- Completed follow-ups had their original remarks overwritten by the completion notes, so move what is there.
UPDATE "follow_ups"
SET "completion_remarks" = "remarks", "remarks" = NULL
WHERE "status" = 'COMPLETED' AND "remarks" IS NOT NULL;
