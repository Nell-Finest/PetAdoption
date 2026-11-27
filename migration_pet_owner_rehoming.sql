-- Add pet-owner rehoming submissions and admin review to an existing installation.
-- Run once with: psql -U postgres -d pet_adoption -f migration_pet_owner_rehoming.sql
BEGIN;

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_role_check;
UPDATE users SET role='adopter' WHERE role='pet_owner';
ALTER TABLE users
    ADD CONSTRAINT users_role_check
    CHECK (role IN ('adopter','staff','admin'));

ALTER TABLE pets
    ADD COLUMN IF NOT EXISTS vaccination_status VARCHAR(20) NOT NULL DEFAULT 'Unknown'
        CHECK (vaccination_status IN ('Yes','No','Unknown')),
    ADD COLUMN IF NOT EXISTS neutered_status VARCHAR(20) NOT NULL DEFAULT 'Unknown'
        CHECK (neutered_status IN ('Yes','No','Unknown')),
    ADD COLUMN IF NOT EXISTS rehoming_reason TEXT,
    ADD COLUMN IF NOT EXISTS submission_owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS review_status VARCHAR(24) NOT NULL DEFAULT 'Approved'
        CHECK (review_status IN ('Pending','Approved','Rejected','Information Requested')),
    ADD COLUMN IF NOT EXISTS review_note TEXT,
    ADD COLUMN IF NOT EXISTS reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_pets_owner
    ON pets(submission_owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pets_review
    ON pets(review_status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_owner_active_pet_submission
    ON pets(submission_owner_id, lower(name), type)
    WHERE submission_owner_id IS NOT NULL
      AND review_status <> 'Rejected'
      AND status <> 'Adopted';

CREATE TABLE IF NOT EXISTS pet_photos (
    id         SERIAL PRIMARY KEY,
    pet_id     INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
    photo      VARCHAR(255) NOT NULL,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (pet_id, photo)
);
CREATE INDEX IF NOT EXISTS idx_pet_photos_pet
    ON pet_photos(pet_id, sort_order, id);

CREATE TABLE IF NOT EXISTS pet_submission_history (
    id              SERIAL PRIMARY KEY,
    pet_id          INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
    from_status     VARCHAR(24),
    to_status       VARCHAR(24) NOT NULL
                    CHECK (to_status IN ('Pending','Approved','Rejected','Information Requested')),
    changed_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    public_note     TEXT,
    created_at      TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_pet_submission_history_pet
    ON pet_submission_history(pet_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
    id             SERIAL PRIMARY KEY,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id INTEGER NOT NULL REFERENCES adoption_applications(id) ON DELETE CASCADE,
    pet_id         INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
    message        VARCHAR(240) NOT NULL,
    read_at        TIMESTAMP,
    created_at     TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
    ON notifications(user_id, read_at, created_at DESC);

COMMIT;
