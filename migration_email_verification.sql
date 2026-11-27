-- Add email verification for new accounts while preserving existing accounts as verified.
BEGIN;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP;

UPDATE users
SET email_verified_at = created_at
WHERE is_verified = TRUE AND email_verified_at IS NULL;
ALTER TABLE users ALTER COLUMN is_verified SET DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS email_verifications (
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
ALTER TABLE email_verifications
    ADD COLUMN IF NOT EXISTS recipient_email VARCHAR(150),
    ADD COLUMN IF NOT EXISTS purpose VARCHAR(20) NOT NULL DEFAULT 'registration'
        CHECK (purpose IN ('registration','email_change'));
UPDATE email_verifications ev
SET recipient_email = u.email
FROM users u
WHERE ev.user_id = u.id AND ev.recipient_email IS NULL;
ALTER TABLE email_verifications ALTER COLUMN recipient_email SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_email_verifications_user_created
    ON email_verifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_verifications_ip_created
    ON email_verifications(request_ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_verifications_target
    ON email_verifications(user_id, purpose, recipient_email, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_email_verifications_active_user
    ON email_verifications(user_id)
    WHERE verified_at IS NULL AND invalidated_at IS NULL;

COMMIT;
