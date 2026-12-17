-- A student can be paused or stopped, with a reason, and restarted (owner decision 2026-12-17). Additive only; no row changes.
ALTER TYPE "MentoringActivationStatus" ADD VALUE 'STUDENT_PAUSED';
ALTER TYPE "MentoringActivationStatus" ADD VALUE 'STUDENT_STOPPED';
ALTER TYPE "WorkflowHoldKind" ADD VALUE 'PAUSE';
ALTER TYPE "WorkflowHoldKind" ADD VALUE 'STOP';
ALTER TABLE "workflow_holds" ADD COLUMN "reason_code" TEXT;
