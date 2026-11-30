-- Add branch ownership to the existing centralized database without removing records.
BEGIN;

CREATE TABLE branches (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    address VARCHAR(500) NOT NULL,
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(150) NOT NULL,
    administrator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT branches_name_not_empty CHECK (BTRIM(name) <> ''),
    CONSTRAINT branches_address_not_empty CHECK (BTRIM(address) <> ''),
    CONSTRAINT branches_phone_not_empty CHECK (BTRIM(phone) <> ''),
    CONSTRAINT branches_email_valid CHECK (email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$')
);

CREATE UNIQUE INDEX uq_branches_lower_name ON branches (LOWER(name));
CREATE UNIQUE INDEX uq_branches_lower_email ON branches (LOWER(email));

INSERT INTO branches (name, address, phone, email)
VALUES ('Main Branch', 'Address to be updated', '+10000000000', 'main-branch@petadopt.test')
ON CONFLICT DO NOTHING;

ALTER TABLE users ALTER COLUMN role TYPE VARCHAR(20);
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('adopter','staff','branch_admin','admin'));
ALTER TABLE pets DROP CONSTRAINT IF EXISTS pets_gender_check;
ALTER TABLE pets ADD CONSTRAINT pets_gender_check CHECK (gender IN ('Male','Female','Unknown'));
ALTER TABLE pets DROP CONSTRAINT IF EXISTS pets_status_check;
ALTER TABLE pets ADD CONSTRAINT pets_status_check
    CHECK (status IN ('Available','Pending Adoption','Adopted','Unavailable'));
ALTER TABLE users ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;

ALTER TABLE pets ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE pet_photos ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE pet_submission_attachments ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE adoption_applications ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE adoption_applications ADD COLUMN preferred_branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE adoption_documents ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE adoption_status_history ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE adoption_interviews ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE adoption_history ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE pet_submission_history ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE pet_deletion_audit ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE pet_health_records ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE notifications ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;
ALTER TABLE activity_logs ADD COLUMN branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL;

UPDATE users
SET branch_id = (SELECT id FROM branches ORDER BY id LIMIT 1)
WHERE role IN ('staff','branch_admin') AND branch_id IS NULL;

UPDATE pets
SET branch_id = (SELECT id FROM branches ORDER BY id LIMIT 1)
WHERE branch_id IS NULL;

UPDATE adoption_applications a
SET branch_id = p.branch_id
FROM pets p
WHERE p.id = a.pet_id AND a.branch_id IS NULL;

UPDATE pet_photos x
SET branch_id = p.branch_id
FROM pets p
WHERE p.id = x.pet_id AND x.branch_id IS NULL;

UPDATE pet_submission_attachments x
SET branch_id = p.branch_id
FROM pets p
WHERE p.id = x.pet_id AND x.branch_id IS NULL;

UPDATE adoption_documents x
SET branch_id = a.branch_id
FROM adoption_applications a
WHERE a.id = x.application_id AND x.branch_id IS NULL;

UPDATE adoption_status_history x
SET branch_id = a.branch_id
FROM adoption_applications a
WHERE a.id = x.application_id AND x.branch_id IS NULL;

UPDATE adoption_interviews x
SET branch_id = a.branch_id
FROM adoption_applications a
WHERE a.id = x.application_id AND x.branch_id IS NULL;

UPDATE adoption_history h
SET branch_id = p.branch_id
FROM pets p
WHERE p.id = h.pet_id AND h.branch_id IS NULL;

UPDATE pet_submission_history h
SET branch_id = p.branch_id
FROM pets p
WHERE p.id = h.pet_id AND h.branch_id IS NULL;

UPDATE pet_deletion_audit h
SET branch_id = p.branch_id
FROM pets p
WHERE p.id = h.pet_id AND h.branch_id IS NULL;

UPDATE pet_health_records h
SET branch_id = p.branch_id
FROM pets p
WHERE p.id = h.pet_id AND h.branch_id IS NULL;

UPDATE notifications n
SET branch_id = p.branch_id
FROM pets p
WHERE p.id = n.pet_id AND n.branch_id IS NULL;

UPDATE activity_logs l
SET branch_id = u.branch_id
FROM users u
WHERE u.id = l.user_id AND l.branch_id IS NULL;

ALTER TABLE pets ALTER COLUMN branch_id SET NOT NULL;
CREATE INDEX idx_users_branch_role ON users(branch_id, role, is_active);
CREATE UNIQUE INDEX uq_users_branch_admin ON users(branch_id)
    WHERE role='branch_admin' AND branch_id IS NOT NULL;
CREATE INDEX idx_pets_branch_status ON pets(branch_id, status, deleted_at);
CREATE INDEX idx_pet_photos_branch ON pet_photos(branch_id, pet_id);
CREATE INDEX idx_submission_attachments_branch ON pet_submission_attachments(branch_id, pet_id);
CREATE INDEX idx_applications_branch_status ON adoption_applications(branch_id, status, created_at DESC);
CREATE INDEX idx_adoption_documents_branch ON adoption_documents(branch_id, application_id);
CREATE INDEX idx_adoption_status_history_branch ON adoption_status_history(branch_id, application_id, created_at);
CREATE INDEX idx_adoption_interviews_branch ON adoption_interviews(branch_id, application_id, scheduled_at);
CREATE INDEX idx_adoption_history_branch_date ON adoption_history(branch_id, adoption_date DESC);
CREATE INDEX idx_submission_history_branch ON pet_submission_history(branch_id, pet_id, created_at);
CREATE INDEX idx_pet_deletion_audit_branch ON pet_deletion_audit(branch_id, created_at DESC);
CREATE INDEX idx_health_records_branch ON pet_health_records(branch_id, pet_id);
CREATE INDEX idx_notifications_branch ON notifications(branch_id, created_at DESC);
CREATE INDEX idx_activity_logs_branch ON activity_logs(branch_id, created_at DESC);

COMMIT;
