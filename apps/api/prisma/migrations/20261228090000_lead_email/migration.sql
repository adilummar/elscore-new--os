-- The parent's email on a lead (owner request 2026-12-28). Optional, empty for existing leads.
ALTER TABLE "leads" ADD COLUMN "email" TEXT;
