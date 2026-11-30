BEGIN;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS auth_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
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

CREATE INDEX IF NOT EXISTS idx_password_reset_user_created
    ON password_reset_tokens(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_password_reset_ip_created
    ON password_reset_tokens(request_ip_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_password_reset_email_created
    ON password_reset_tokens(request_email_hash, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_password_reset_active_user
    ON password_reset_tokens(user_id)
    WHERE user_id IS NOT NULL AND consumed_at IS NULL AND invalidated_at IS NULL;

COMMIT;
