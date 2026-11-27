CREATE INDEX IF NOT EXISTS idx_users_created_at
    ON users(created_at);
CREATE INDEX IF NOT EXISTS idx_email_verifications_created_at
    ON email_verifications(created_at);
CREATE INDEX IF NOT EXISTS idx_pets_analytics_created
    ON pets(created_at, type, status, review_status);
CREATE INDEX IF NOT EXISTS idx_pet_submission_history_created
    ON pet_submission_history(created_at, changed_by);
CREATE INDEX IF NOT EXISTS idx_adoption_applications_created
    ON adoption_applications(created_at);
CREATE INDEX IF NOT EXISTS idx_adoption_status_history_created
    ON adoption_status_history(created_at, changed_by);
CREATE INDEX IF NOT EXISTS idx_adoption_history_date
    ON adoption_history(adoption_date, pet_id);
CREATE INDEX IF NOT EXISTS idx_notifications_created
    ON notifications(created_at);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created
    ON activity_logs(created_at, user_id);
