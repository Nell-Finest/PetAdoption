-- Add Investigator as a branch-scoped staff-equivalent role.
BEGIN;

UPDATE users
SET branch_id = (SELECT id FROM branches ORDER BY id LIMIT 1)
WHERE role IN ('staff','branch_admin','investigator') AND branch_id IS NULL;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('adopter','staff','investigator','branch_admin','admin'));

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_branch_required_check;
ALTER TABLE users ADD CONSTRAINT users_branch_required_check
    CHECK (role NOT IN ('staff','investigator','branch_admin') OR branch_id IS NOT NULL);

COMMIT;
