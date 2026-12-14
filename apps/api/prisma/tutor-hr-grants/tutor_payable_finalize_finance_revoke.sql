-- MANUAL SCRIPT, NOT A MIGRATION (see README.md). Never run by "prisma migrate deploy" or "prisma db seed".
--
-- WHY: owner decision 2026-12-14. The HR Manager finalizes tutor payables; Finance controls payment execution
-- and recording, not finalization. The seed used to give tutor.payable.finalize to FINANCE_HEAD and
-- FINANCE_MANAGER as well. seed.ts no longer does, but the seed never removes links from an existing database,
-- so staging keeps them until this script runs.
--
-- WHAT IT REMOVES: at most 2 links, and nothing else:
--   FINANCE_HEAD    -> tutor.payable.finalize
--   FINANCE_MANAGER -> tutor.payable.finalize
-- HR_MANAGER and CEO keep finalize. Finance roles keep tutor.payable.read, tutor.payable.manage and
-- payroll.payment.manage. No role, permission row, user or payable run is changed. Safe to run twice: the
-- second run removes 0 rows.
--
-- UNDO (if ever needed): the preview lists the exact removed links; re-insert them with
--   INSERT INTO role_permissions (role_id, permission_id)
--   SELECT r.id, p.id FROM roles r, permissions p
--   WHERE r.code IN ('FINANCE_HEAD','FINANCE_MANAGER') AND p.code = 'tutor.payable.finalize'
--   ON CONFLICT (role_id, permission_id) DO NOTHING;
--
-- Run (preview; nothing is saved because COMMIT is commented out and psql rolls back when it exits):
--   psql -v ON_ERROR_STOP=1 -d elscore_os_staging -f tutor_payable_finalize_finance_revoke.sql
-- To commit (only after the owner approves the preview): copy to /var/tmp, replace only the final "-- COMMIT;"
-- with "COMMIT;", check with "tail -n 3", run the copy. Never edit the file in the repository.
-- RBAC permissions are cached in Redis for about 5 minutes, so the change shows after that.

\set ON_ERROR_STOP on
BEGIN;

SELECT current_database() AS target_database;   -- must be the staging database

-- Guard: HR_MANAGER must still hold finalize, otherwise nobody in HR could finalize after this script.
DO $guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM role_permissions rp
    JOIN roles r ON r.id = rp.role_id AND r.code = 'HR_MANAGER'
    JOIN permissions p ON p.id = rp.permission_id AND p.code = 'tutor.payable.finalize') THEN
    RAISE EXCEPTION 'HR_MANAGER does not hold tutor.payable.finalize; grant it before removing Finance access';
  END IF;
END
$guard$;

-- Preview: the links that will be removed. These are the rows to review (expect 2 the first time, 0 after).
SELECT r.code AS role_code, p.code AS permission_code
FROM role_permissions rp
JOIN roles r ON r.id = rp.role_id
JOIN permissions p ON p.id = rp.permission_id
WHERE r.code IN ('FINANCE_HEAD', 'FINANCE_MANAGER') AND p.code = 'tutor.payable.finalize'
ORDER BY r.code;

DELETE FROM role_permissions rp
USING roles r, permissions p
WHERE rp.role_id = r.id AND rp.permission_id = p.id
  AND r.code IN ('FINANCE_HEAD', 'FINANCE_MANAGER')
  AND p.code = 'tutor.payable.finalize';

-- Result: the roles that still hold finalize (expect CEO and HR_MANAGER, and no FINANCE_* role).
SELECT r.code AS role_holding_tutor_payable_finalize
FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id
WHERE p.code = 'tutor.payable.finalize' ORDER BY r.code;

-- COMMIT only if the DELETE count matches the preview and no FINANCE_* role is listed; otherwise ROLLBACK.
-- COMMIT;
