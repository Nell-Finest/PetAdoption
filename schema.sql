-- Pet Adoption System - PostgreSQL schema
-- Run once after creating the pet_adoption database:
-- psql -U postgres -d pet_adoption -f schema.sql

CREATE TABLE branches (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    address VARCHAR(500) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(150) NOT NULL,
    latitude NUMERIC(10,8),
    longitude NUMERIC(11,8),
    map_address TEXT,
    place_id VARCHAR(200),
    administrator_id INTEGER,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT branches_name_not_empty CHECK (BTRIM(name) <> ''),
    CONSTRAINT branches_address_not_empty CHECK (BTRIM(address) <> ''),
    CONSTRAINT branches_phone_not_empty CHECK (BTRIM(phone) <> ''),
    CONSTRAINT branches_email_valid CHECK (email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$'),
    CONSTRAINT branches_latitude_valid CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
    CONSTRAINT branches_longitude_valid CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
    CONSTRAINT branches_location_pair CHECK ((latitude IS NULL) = (longitude IS NULL)),
    CONSTRAINT branches_map_address_nonempty CHECK (map_address IS NULL OR BTRIM(map_address) <> '')
);
CREATE UNIQUE INDEX uq_branches_lower_name ON branches (LOWER(name));
CREATE UNIQUE INDEX uq_branches_lower_email ON branches (LOWER(email));
CREATE INDEX idx_branches_active_location ON branches(is_active)
    WHERE latitude IS NOT NULL AND longitude IS NOT NULL;

INSERT INTO branches (id, name, address, phone, email)
VALUES (1, 'Main Branch', 'Address to be updated', '+10000000000', 'main-branch@petadopt.test');
SELECT setval(pg_get_serial_sequence('branches', 'id'), (SELECT MAX(id) FROM branches));

CREATE TABLE users (
    id            SERIAL PRIMARY KEY,
    full_name     VARCHAR(120) NOT NULL,
    email         VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    phone         VARCHAR(30),
    address       TEXT,
    terms_accepted BOOLEAN NOT NULL DEFAULT FALSE,
    terms_accepted_at TIMESTAMP,
    role          VARCHAR(20) NOT NULL DEFAULT 'adopter'
                  CHECK (role IN ('adopter','staff','investigator','branch_admin','admin')),
    branch_id     INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    is_verified   BOOLEAN NOT NULL DEFAULT FALSE,
    auth_version  INTEGER NOT NULL DEFAULT 0,
    email_verified_at TIMESTAMP,
    created_at    TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT users_terms_acceptance_check
        CHECK (NOT terms_accepted OR terms_accepted_at IS NOT NULL),
    CONSTRAINT users_branch_required_check
        CHECK (role NOT IN ('staff','investigator','branch_admin') OR branch_id IS NOT NULL)
);
ALTER TABLE branches ADD CONSTRAINT branches_administrator_fk
    FOREIGN KEY (administrator_id) REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX idx_users_created_at ON users(created_at);
CREATE INDEX idx_users_branch_role ON users(branch_id, role, is_active);
CREATE UNIQUE INDEX uq_users_branch_admin ON users(branch_id)
    WHERE role='branch_admin' AND branch_id IS NOT NULL;
CREATE TABLE email_verifications (
    id                       BIGSERIAL PRIMARY KEY,
    user_id                  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_email          VARCHAR(150) NOT NULL,
    purpose                  VARCHAR(20) NOT NULL DEFAULT 'registration'
                             CHECK (purpose IN ('registration','email_change')),
    verification_code_hash   VARCHAR(255) NOT NULL,
    expires_at               TIMESTAMP NOT NULL,
    attempts                 SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    resend_available_at      TIMESTAMP NOT NULL,
    verified_at              TIMESTAMP,
    invalidated_at           TIMESTAMP,
    request_ip_hash          CHAR(64) NOT NULL,
    created_at               TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_email_verifications_user_created
    ON email_verifications(user_id, created_at DESC);
CREATE INDEX idx_email_verifications_ip_created
    ON email_verifications(request_ip_hash, created_at DESC);
CREATE INDEX idx_email_verifications_target
    ON email_verifications(user_id, purpose, recipient_email, created_at DESC);
CREATE INDEX idx_email_verifications_created_at ON email_verifications(created_at);
CREATE UNIQUE INDEX uq_email_verifications_active_user
    ON email_verifications(user_id)
    WHERE verified_at IS NULL AND invalidated_at IS NULL;

CREATE TABLE password_reset_tokens (
    id                       BIGSERIAL PRIMARY KEY,
    user_id                  INTEGER REFERENCES users(id) ON DELETE CASCADE,
    request_email_hash       CHAR(64) NOT NULL,
    verification_code_hash   VARCHAR(255),
    reset_token_hash         CHAR(64),
    expires_at               TIMESTAMP NOT NULL,
    resend_available_at      TIMESTAMP NOT NULL,
    attempts                 SMALLINT NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    verified_at              TIMESTAMP,
    consumed_at              TIMESTAMP,
    invalidated_at           TIMESTAMP,
    request_ip_hash          CHAR(64) NOT NULL,
    created_at               TIMESTAMP NOT NULL DEFAULT NOW(),
    CHECK ((user_id IS NULL) = (verification_code_hash IS NULL)),
    CHECK (reset_token_hash IS NULL OR verified_at IS NOT NULL)
);
CREATE INDEX idx_password_reset_user_created
    ON password_reset_tokens(user_id, created_at DESC);
CREATE INDEX idx_password_reset_ip_created
    ON password_reset_tokens(request_ip_hash, created_at DESC);
CREATE INDEX idx_password_reset_email_created
    ON password_reset_tokens(request_email_hash, created_at DESC);
CREATE UNIQUE INDEX uq_password_reset_active_user
    ON password_reset_tokens(user_id)
    WHERE user_id IS NOT NULL AND consumed_at IS NULL AND invalidated_at IS NULL;

CREATE TABLE pets (
    id           SERIAL PRIMARY KEY,
    name         VARCHAR(80) NOT NULL,
    type         VARCHAR(20) NOT NULL CHECK (type IN ('Dog','Cat','Rabbit','Bird','Other')),
    breed        VARCHAR(80),
    age_months   INTEGER NOT NULL CHECK (age_months >= 0),
    gender       VARCHAR(10) NOT NULL CHECK (gender IN ('Male','Female','Unknown')),
    size         VARCHAR(10) NOT NULL CHECK (size IN ('Small','Medium','Large')),
    color        VARCHAR(50),
    description  TEXT,
    health_info  TEXT,
    vaccination_status VARCHAR(20) NOT NULL DEFAULT 'Unknown'
                 CHECK (vaccination_status IN ('Yes','No','Unknown')),
    neutered_status VARCHAR(20) NOT NULL DEFAULT 'Unknown'
                 CHECK (neutered_status IN ('Yes','No','Unknown')),
    rehoming_reason TEXT,
    submission_owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    review_status VARCHAR(24) NOT NULL DEFAULT 'Approved'
                 CHECK (review_status IN ('Pending','Needs More Information','Resubmitted for Review','Approved','Rejected')),
    review_note  TEXT,
    reviewed_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at  TIMESTAMP,
    deleted_at   TIMESTAMP,
    deleted_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    deletion_reason VARCHAR(32),
    deletion_reason_details TEXT,
    photo        VARCHAR(255),
    status       VARCHAR(20) NOT NULL DEFAULT 'Available'
                 CHECK (status IN ('Available','Pending Adoption','Adopted','Unavailable')),
    created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    branch_id    INTEGER NOT NULL DEFAULT 1 REFERENCES branches(id) ON DELETE RESTRICT,
    created_at   TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_pets_status ON pets(status);
CREATE INDEX idx_pets_branch_status ON pets(branch_id, status, deleted_at);
CREATE INDEX idx_pets_type   ON pets(type);
CREATE INDEX idx_pets_owner ON pets(submission_owner_id, created_at DESC);
CREATE INDEX idx_pets_review ON pets(review_status, created_at DESC);
CREATE INDEX idx_pets_analytics_created ON pets(created_at, type, status, review_status);
CREATE UNIQUE INDEX uq_owner_active_pet_submission
    ON pets(submission_owner_id, lower(name), type)
    WHERE submission_owner_id IS NOT NULL
      AND review_status <> 'Rejected'
      AND status <> 'Adopted'
      AND deleted_at IS NULL;

CREATE INDEX idx_pets_deleted_at ON pets(deleted_at, created_at DESC)
    WHERE deleted_at IS NOT NULL;

CREATE TABLE pet_deletion_audit (
    id              SERIAL PRIMARY KEY,
    pet_id          INTEGER NOT NULL REFERENCES pets(id) ON DELETE RESTRICT,
    branch_id       INTEGER REFERENCES branches(id) ON DELETE SET NULL,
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
CREATE INDEX idx_pet_deletion_audit_pet ON pet_deletion_audit(pet_id, created_at DESC);

CREATE TABLE pet_photos (
    id         SERIAL PRIMARY KEY,
    pet_id     INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
    branch_id  INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    photo      VARCHAR(255) NOT NULL,
    sort_order SMALLINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (pet_id, photo)
);
CREATE INDEX idx_pet_photos_pet ON pet_photos(pet_id, sort_order, id);
CREATE INDEX idx_pet_photos_branch ON pet_photos(branch_id, pet_id);

CREATE TABLE pet_submission_history (
    id              SERIAL PRIMARY KEY,
    pet_id          INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
    branch_id       INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    from_status     VARCHAR(24),
    to_status       VARCHAR(24) NOT NULL
                    CHECK (to_status IN ('Pending','Needs More Information','Resubmitted for Review','Approved','Rejected')),
    changed_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    public_note     TEXT,
    details         JSONB,
    created_at      TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_pet_submission_history_pet ON pet_submission_history(pet_id, created_at);
CREATE INDEX idx_pet_submission_history_created ON pet_submission_history(created_at, changed_by);

CREATE TABLE pet_submission_attachments (
    id              SERIAL PRIMARY KEY,
    pet_id          INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
    branch_id       INTEGER REFERENCES branches(id) ON DELETE SET NULL,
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
CREATE INDEX idx_pet_submission_attachments_history
    ON pet_submission_attachments(history_id, created_at, id);
CREATE INDEX idx_submission_attachments_branch ON pet_submission_attachments(branch_id, pet_id);

CREATE TABLE adoption_applications (
    id               SERIAL PRIMARY KEY,
    pet_id           INTEGER NOT NULL REFERENCES pets(id)  ON DELETE CASCADE,
    branch_id        INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    preferred_branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    adopter_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    applicant_full_name VARCHAR(120),
    applicant_age    SMALLINT CHECK (applicant_age BETWEEN 18 AND 120),
    applicant_gender VARCHAR(30),
    applicant_phone  VARCHAR(30),
    applicant_email  VARCHAR(150),
    applicant_address TEXT,
    occupation       VARCHAR(120),
    pet_name_snapshot VARCHAR(80),
    pet_type_snapshot VARCHAR(20),
    pet_breed_snapshot VARCHAR(80),
    pet_age_months_snapshot INTEGER,
    reason           TEXT NOT NULL,
    reason_for_pet   TEXT,
    housing_type     VARCHAR(30) NOT NULL,
    home_ownership   VARCHAR(20),
    fenced_yard      BOOLEAN,
    household_members SMALLINT CHECK (household_members BETWEEN 1 AND 30),
    household_agrees BOOLEAN,
    has_other_pets   BOOLEAN NOT NULL DEFAULT FALSE,
    other_pets_details TEXT,
    owned_pet_before BOOLEAN,
    currently_has_pets BOOLEAN,
    caregiver_name   VARCHAR(200),
    hours_alone      SMALLINT CHECK (hours_alone BETWEEN 0 AND 24),
    can_provide_care BOOLEAN,
    willing_medical_care BOOLEAN,
    lifetime_commitment BOOLEAN,
    post_adoption_monitoring BOOLEAN,
    terms_accepted   BOOLEAN NOT NULL DEFAULT FALSE,
    terms_accepted_at TIMESTAMP,
    pet_experience   TEXT,
    status           VARCHAR(20) NOT NULL DEFAULT 'Pending'
                     CHECK (status IN ('Pending','Under Review','For Interview','Approved','Rejected','Completed')),
    staff_remarks    TEXT,
    reviewed_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at      TIMESTAMP,
    created_at       TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMP NOT NULL DEFAULT NOW()
);
-- An adopter cannot have two active applications for the same pet
CREATE UNIQUE INDEX uq_open_application
    ON adoption_applications(pet_id, adopter_id)
    WHERE status IN ('Pending','Under Review','For Interview');
CREATE UNIQUE INDEX uq_approved_application_per_pet
    ON adoption_applications(pet_id)
    WHERE status = 'Approved';
CREATE INDEX idx_adoption_applications_adopter ON adoption_applications(adopter_id, created_at DESC);
CREATE INDEX idx_adoption_applications_status ON adoption_applications(status, created_at DESC);
CREATE INDEX idx_adoption_applications_created ON adoption_applications(created_at);
CREATE INDEX idx_applications_branch_status ON adoption_applications(branch_id, status, created_at DESC);

CREATE TABLE adoption_documents (
    id             SERIAL PRIMARY KEY,
    application_id INTEGER NOT NULL REFERENCES adoption_applications(id) ON DELETE CASCADE,
    branch_id      INTEGER REFERENCES branches(id) ON DELETE SET NULL,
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

CREATE TABLE adoption_status_history (
    id             SERIAL PRIMARY KEY,
    application_id INTEGER NOT NULL REFERENCES adoption_applications(id) ON DELETE CASCADE,
    branch_id      INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    from_status    VARCHAR(20),
    to_status      VARCHAR(20) NOT NULL
                   CHECK (to_status IN ('Pending','Under Review','For Interview','Approved','Rejected','Completed')),
    changed_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    public_note    TEXT,
    internal_note  TEXT,
    created_at     TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_adoption_status_history_application ON adoption_status_history(application_id, created_at);
CREATE INDEX idx_adoption_status_history_created ON adoption_status_history(created_at, changed_by);
CREATE INDEX idx_adoption_status_history_branch ON adoption_status_history(branch_id, application_id, created_at);

CREATE TABLE adoption_interviews (
    id             SERIAL PRIMARY KEY,
    application_id INTEGER NOT NULL REFERENCES adoption_applications(id) ON DELETE CASCADE,
    branch_id      INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    scheduled_at   TIMESTAMP NOT NULL,
    assessment     TEXT NOT NULL DEFAULT '',
    interview_status VARCHAR(20) NOT NULL DEFAULT 'Scheduled'
                     CHECK (interview_status IN ('Scheduled','Completed','Cancelled')),
    created_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at     TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_adoption_interviews_application ON adoption_interviews(application_id, scheduled_at);
CREATE INDEX idx_adoption_interviews_branch ON adoption_interviews(branch_id, application_id, scheduled_at);

CREATE TABLE pet_health_records (
    id            SERIAL PRIMARY KEY,
    pet_id        INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
    branch_id     INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    record_type   VARCHAR(20) NOT NULL
                  CHECK (record_type IN ('Vaccination','Medical','Checkup','Treatment')),
    title         VARCHAR(120) NOT NULL,
    notes         TEXT,
    record_date   DATE NOT NULL,
    next_due_date DATE,
    veterinarian  VARCHAR(120),
    created_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at    TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_health_pet ON pet_health_records(pet_id);

CREATE TABLE adoption_history (
    id             SERIAL PRIMARY KEY,
    pet_id         INTEGER NOT NULL REFERENCES pets(id)  ON DELETE CASCADE,
    branch_id      INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    adopter_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id INTEGER NOT NULL UNIQUE REFERENCES adoption_applications(id) ON DELETE CASCADE,
    approved_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    adoption_date  DATE NOT NULL DEFAULT CURRENT_DATE
);
CREATE INDEX idx_adoption_history_date ON adoption_history(adoption_date, pet_id);
CREATE INDEX idx_adoption_history_branch_date ON adoption_history(branch_id, adoption_date DESC);

CREATE TABLE notifications (
    id             SERIAL PRIMARY KEY,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    application_id INTEGER REFERENCES adoption_applications(id) ON DELETE CASCADE,
    pet_id         INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
    branch_id      INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    event_type     VARCHAR(40) NOT NULL DEFAULT 'adoption_application',
    title          VARCHAR(120) NOT NULL DEFAULT 'Adoption update',
    message        VARCHAR(240) NOT NULL,
    dedupe_key     VARCHAR(180),
    read_at        TIMESTAMP,
    created_at     TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notifications_user_unread ON notifications(user_id, read_at, created_at DESC);
CREATE INDEX idx_notifications_created ON notifications(created_at);
CREATE INDEX idx_notifications_branch ON notifications(branch_id, created_at DESC);
CREATE UNIQUE INDEX uq_notifications_user_dedupe
    ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

-- Supports the admin "view system activities" requirement
CREATE TABLE activity_logs (
    id         SERIAL PRIMARY KEY,
    user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    branch_id  INTEGER REFERENCES branches(id) ON DELETE SET NULL,
    action     VARCHAR(60) NOT NULL,
    details    TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_activity_logs_created ON activity_logs(created_at, user_id);
CREATE INDEX idx_activity_logs_branch ON activity_logs(branch_id, created_at DESC);
