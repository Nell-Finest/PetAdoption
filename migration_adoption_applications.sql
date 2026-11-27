-- Upgrade an existing Pet Adoption System database for the extended application workflow.
-- Run once with: psql -U postgres -d pet_adoption -f migration_adoption_applications.sql
BEGIN;

ALTER TABLE adoption_applications
    ADD COLUMN IF NOT EXISTS applicant_full_name VARCHAR(120),
    ADD COLUMN IF NOT EXISTS applicant_age SMALLINT CHECK (applicant_age BETWEEN 18 AND 120),
    ADD COLUMN IF NOT EXISTS applicant_gender VARCHAR(30),
    ADD COLUMN IF NOT EXISTS applicant_phone VARCHAR(30),
    ADD COLUMN IF NOT EXISTS applicant_email VARCHAR(150),
    ADD COLUMN IF NOT EXISTS applicant_address TEXT,
    ADD COLUMN IF NOT EXISTS occupation VARCHAR(120),
    ADD COLUMN IF NOT EXISTS pet_name_snapshot VARCHAR(80),
    ADD COLUMN IF NOT EXISTS pet_type_snapshot VARCHAR(20),
    ADD COLUMN IF NOT EXISTS pet_breed_snapshot VARCHAR(80),
    ADD COLUMN IF NOT EXISTS pet_age_months_snapshot INTEGER,
    ADD COLUMN IF NOT EXISTS reason_for_pet TEXT,
    ADD COLUMN IF NOT EXISTS home_ownership VARCHAR(20),
    ADD COLUMN IF NOT EXISTS fenced_yard BOOLEAN,
    ADD COLUMN IF NOT EXISTS household_members SMALLINT CHECK (household_members BETWEEN 1 AND 30),
    ADD COLUMN IF NOT EXISTS household_agrees BOOLEAN,
    ADD COLUMN IF NOT EXISTS other_pets_details TEXT,
    ADD COLUMN IF NOT EXISTS owned_pet_before BOOLEAN,
    ADD COLUMN IF NOT EXISTS currently_has_pets BOOLEAN,
    ADD COLUMN IF NOT EXISTS caregiver_name VARCHAR(200),
    ADD COLUMN IF NOT EXISTS hours_alone SMALLINT CHECK (hours_alone BETWEEN 0 AND 24),
    ADD COLUMN IF NOT EXISTS can_provide_care BOOLEAN,
    ADD COLUMN IF NOT EXISTS willing_medical_care BOOLEAN,
    ADD COLUMN IF NOT EXISTS lifetime_commitment BOOLEAN,
    ADD COLUMN IF NOT EXISTS post_adoption_monitoring BOOLEAN,
    ADD COLUMN IF NOT EXISTS terms_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

ALTER TABLE adoption_applications
    DROP CONSTRAINT IF EXISTS adoption_applications_status_check;
ALTER TABLE adoption_applications
    ADD CONSTRAINT adoption_applications_status_check
    CHECK (status IN ('Pending','Under Review','For Interview','Approved','Rejected','Completed'));

DROP INDEX IF EXISTS uq_open_application;
CREATE UNIQUE INDEX uq_open_application
    ON adoption_applications(pet_id, adopter_id)
    WHERE status IN ('Pending','Under Review','For Interview');
CREATE INDEX IF NOT EXISTS idx_adoption_applications_adopter
    ON adoption_applications(adopter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_adoption_applications_status
    ON adoption_applications(status, created_at DESC);

CREATE TABLE IF NOT EXISTS adoption_documents (
    id             SERIAL PRIMARY KEY,
    application_id INTEGER NOT NULL REFERENCES adoption_applications(id) ON DELETE CASCADE,
    document_type  VARCHAR(30) NOT NULL
                   CHECK (document_type IN ('valid_id','proof_of_address','home_photo')),
    original_name  VARCHAR(255) NOT NULL,
    storage_name   VARCHAR(80) NOT NULL UNIQUE,
    mime_type      VARCHAR(100) NOT NULL
                   CHECK (mime_type IN ('image/jpeg','image/png','application/pdf')),
    size_bytes     INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
    created_at     TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (application_id, document_type)
);
ALTER TABLE adoption_documents
    DROP CONSTRAINT IF EXISTS adoption_documents_size_bytes_check;
ALTER TABLE adoption_documents
    ADD CONSTRAINT adoption_documents_size_bytes_check
    CHECK (size_bytes BETWEEN 1 AND 2097152);

CREATE TABLE IF NOT EXISTS adoption_status_history (
    id             SERIAL PRIMARY KEY,
    application_id INTEGER NOT NULL REFERENCES adoption_applications(id) ON DELETE CASCADE,
    from_status    VARCHAR(20),
    to_status      VARCHAR(20) NOT NULL
                   CHECK (to_status IN ('Pending','Under Review','For Interview','Approved','Rejected','Completed')),
    changed_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    public_note    TEXT,
    internal_note  TEXT,
    created_at     TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adoption_status_history_application
    ON adoption_status_history(application_id, created_at);

INSERT INTO adoption_status_history (application_id, to_status, changed_by, public_note, created_at)
SELECT a.id, a.status, a.reviewed_by, a.staff_remarks, a.created_at
FROM adoption_applications a
WHERE NOT EXISTS (
    SELECT 1 FROM adoption_status_history h WHERE h.application_id = a.id
);

CREATE TABLE IF NOT EXISTS adoption_interviews (
    id               SERIAL PRIMARY KEY,
    application_id   INTEGER NOT NULL REFERENCES adoption_applications(id) ON DELETE CASCADE,
    scheduled_at     TIMESTAMP NOT NULL,
    assessment       TEXT NOT NULL DEFAULT '',
    interview_status VARCHAR(20) NOT NULL DEFAULT 'Scheduled'
                     CHECK (interview_status IN ('Scheduled','Completed','Cancelled')),
    created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at       TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_adoption_interviews_application
    ON adoption_interviews(application_id, scheduled_at);

COMMIT;
