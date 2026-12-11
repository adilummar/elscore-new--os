-- Saved meeting links the Demo Head manages and the Demo team picks when sharing a demo's link (owner decision 2026-12-11).
-- Additive only: one new table, no existing data changes.
CREATE TABLE "demo_meeting_links" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'GOOGLE_MEET',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_user_id" TEXT NOT NULL,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "demo_meeting_links_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "demo_meeting_links_is_active_idx" ON "demo_meeting_links"("is_active");
