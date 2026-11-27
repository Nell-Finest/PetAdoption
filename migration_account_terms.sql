-- Record agreement to the account Terms and Conditions for new registrations.
BEGIN;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS terms_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMP;

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_terms_acceptance_check;
ALTER TABLE users
    ADD CONSTRAINT users_terms_acceptance_check
    CHECK (NOT terms_accepted OR terms_accepted_at IS NOT NULL);

COMMIT;
