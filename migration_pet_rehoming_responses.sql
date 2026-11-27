-- Add two-way rehoming review responses, private supporting files, and pet notifications.
-- Run after migration_pet_owner_rehoming.sql and migration_unified_user_accounts.sql.
BEGIN;

ALTER TABLE pets
    DROP CONSTRAINT IF EXISTS pets_review_status_check;
UPDATE pets SET review_status='Needs More Information'
WHERE review_status='Information Requested';
ALTER TABLE pets
    ADD CONSTRAINT pets_review_status_check
    CHECK (review_status IN ('Pending','Needs More Information','Resubmitted for Review','Approved','Rejected'));

ALTER TABLE pet_submission_history
    DROP CONSTRAINT IF EXISTS pet_submission_history_to_status_check;
UPDATE pet_submission_history SET to_status='Needs More Information'
WHERE to_status='Information Requested';
ALTER TABLE pet_submission_history
    ADD CONSTRAINT pet_submission_history_to_status_check
    CHECK (to_status IN ('Pending','Needs More Information','Resubmitted for Review','Approved','Rejected'));
ALTER TABLE pet_submission_history
    ADD COLUMN IF NOT EXISTS details JSONB;

CREATE TABLE IF NOT EXISTS pet_submission_attachments (
    id              SERIAL PRIMARY KEY,
    pet_id          INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
    history_id      INTEGER NOT NULL REFERENCES pet_submission_history(id) ON DELETE CASCADE,
    uploaded_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    attachment_type VARCHAR(24) NOT NULL CHECK (attachment_type IN ('photo','supporting_document')),
    photo_path      VARCHAR(255),
    storage_name    VARCHAR(100) UNIQUE,
    original_name   VARCHAR(255) NOT NULL,
    mime_type       VARCHAR(100) NOT NULL
                    CHECK (mime_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
    size_bytes      INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
    created_at      TIMESTAMP NOT NULL DEFAULT NOW(),
    CHECK (
        (attachment_type = 'photo' AND photo_path IS NOT NULL AND storage_name IS NULL) OR
        (attachment_type = 'supporting_document' AND photo_path IS NULL AND storage_name IS NOT NULL)
    )
);
CREATE INDEX IF NOT EXISTS idx_pet_submission_attachments_history
    ON pet_submission_attachments(history_id, created_at, id);

ALTER TABLE notifications
    ALTER COLUMN application_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS event_type VARCHAR(40) NOT NULL DEFAULT 'adoption_application',
    ADD COLUMN IF NOT EXISTS title VARCHAR(120) NOT NULL DEFAULT 'Adoption update',
    ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(180);
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_user_dedupe
    ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

COMMIT;
