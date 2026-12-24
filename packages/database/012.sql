ALTER TABLE user_profiles ADD COLUMN trash_retention_days integer
  CHECK (trash_retention_days IN (7, 30, 90));

CREATE INDEX files_trash_retention ON files (owner_id, deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX file_versions_storage_object ON file_versions (owner_id, object_id);

CREATE TABLE pending_r2_deletions (
  object_key text PRIMARY KEY,
  next_attempt timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX pending_r2_deletions_due ON pending_r2_deletions (next_attempt);
