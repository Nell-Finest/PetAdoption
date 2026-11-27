-- Preserve pet listings and rehoming history when administrators archive records.
BEGIN;

ALTER TABLE pets
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS deleted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS deletion_reason VARCHAR(32),
    ADD COLUMN IF NOT EXISTS deletion_reason_details TEXT;

DROP INDEX IF EXISTS uq_owner_active_pet_submission;
CREATE UNIQUE INDEX uq_owner_active_pet_submission
    ON pets(submission_owner_id, lower(name), type)
    WHERE submission_owner_id IS NOT NULL
      AND review_status <> 'Rejected'
      AND status <> 'Adopted'
      AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_pets_deleted_at
    ON pets(deleted_at, created_at DESC)
    WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS pet_deletion_audit (
    id              SERIAL PRIMARY KEY,
    pet_id          INTEGER NOT NULL REFERENCES pets(id) ON DELETE RESTRICT,
    action          VARCHAR(12) NOT NULL CHECK (action IN ('deleted','restored')),
    actor_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_name      VARCHAR(120),
    reason          VARCHAR(32) CHECK (reason IN ('duplicate','inappropriate','policy_violation','owner_request','other')),
    explanation     TEXT,
    pet_name        VARCHAR(80) NOT NULL,
    pet_type        VARCHAR(20) NOT NULL,
    pet_status      VARCHAR(20) NOT NULL,
    review_status   VARCHAR(24) NOT NULL,
    created_at      TIMESTAMP NOT NULL DEFAULT NOW(),
    CHECK (action <> 'deleted' OR reason IS NOT NULL),
    CHECK (reason <> 'other' OR NULLIF(BTRIM(explanation), '') IS NOT NULL),
    CHECK (action <> 'restored' OR reason IS NULL)
);
CREATE INDEX IF NOT EXISTS idx_pet_deletion_audit_pet
    ON pet_deletion_audit(pet_id, created_at DESC);

COMMIT;
