-- Remove the legacy pet_owner account role without changing user IDs or related records.
-- Run after migration_pet_owner_rehoming.sql on installations that already applied it.
BEGIN;

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_role_check;
UPDATE users SET role='adopter' WHERE role='pet_owner';
ALTER TABLE users
    ADD CONSTRAINT users_role_check
    CHECK (role IN ('adopter','staff','admin'));

COMMIT;
