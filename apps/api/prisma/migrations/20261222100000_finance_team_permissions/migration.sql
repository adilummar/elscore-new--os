-- Finance Head decides which Finance permissions each Finance Manager and Executive has (owner decision 2026-12-22).
-- GRANT adds a permission the role does not give; REMOVE takes away one it does. Rows are history: never deleted,
-- ended by setting ended_at. The Accountant role is no longer seeded; existing role rows are left as they are.
CREATE TYPE "FinancePermissionEffect" AS ENUM ('GRANT', 'REMOVE');

CREATE TABLE "finance_permission_overrides" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "permission_id" TEXT NOT NULL,
    "effect" "FinancePermissionEffect" NOT NULL,
    "reason" TEXT,
    "set_by_user_id" TEXT NOT NULL,
    "set_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),
    "ended_by_user_id" TEXT,
    CONSTRAINT "finance_permission_overrides_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "finance_permission_overrides_not_self" CHECK ("user_id" <> "set_by_user_id")
);

CREATE INDEX "finance_permission_overrides_user_id_ended_at_idx" ON "finance_permission_overrides"("user_id", "ended_at");
-- One live override per person and permission.
CREATE UNIQUE INDEX "finance_permission_overrides_one_live" ON "finance_permission_overrides"("user_id", "permission_id") WHERE "ended_at" IS NULL;

ALTER TABLE "finance_permission_overrides" ADD CONSTRAINT "finance_permission_overrides_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_permission_overrides" ADD CONSTRAINT "finance_permission_overrides_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_permission_overrides" ADD CONSTRAINT "finance_permission_overrides_set_by_user_id_fkey" FOREIGN KEY ("set_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_permission_overrides" ADD CONSTRAINT "finance_permission_overrides_ended_by_user_id_fkey" FOREIGN KEY ("ended_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- History is kept: no deletes, and only ended_at / ended_by_user_id may change, once.
CREATE OR REPLACE FUNCTION finance_permission_overrides_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'finance_permission_overrides rows cannot be deleted';
  END IF;
  IF OLD.ended_at IS NOT NULL
     OR NEW.user_id <> OLD.user_id OR NEW.permission_id <> OLD.permission_id OR NEW.effect <> OLD.effect
     OR NEW.set_by_user_id <> OLD.set_by_user_id OR NEW.set_at <> OLD.set_at
     OR NEW.reason IS DISTINCT FROM OLD.reason THEN
    RAISE EXCEPTION 'finance_permission_overrides rows can only be ended';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER finance_permission_overrides_guard
  BEFORE UPDATE OR DELETE ON "finance_permission_overrides"
  FOR EACH ROW EXECUTE FUNCTION finance_permission_overrides_guard();
