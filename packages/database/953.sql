-- Repair photo privacy schema for databases where the original 999 migration
-- was recorded before its later DDL was added. Keep this as a new migration:
-- applied migration versions are intentionally never replayed.
CREATE TABLE IF NOT EXISTS photo_hidden_files (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 file_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,file_id),
 FOREIGN KEY(owner_id,file_id) REFERENCES files(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS photo_hidden_files_recent ON photo_hidden_files(owner_id,created_at DESC);
ALTER TABLE photo_albums ADD COLUMN IF NOT EXISTS password_hash text;
CREATE TABLE IF NOT EXISTS privacy_activity (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 event text NOT NULL CHECK(event IN ('photo.hidden','photo.unhidden','album.password_set','album.password_removed','photo.redaction_saved','privacy.access_denied')),
 subject_id uuid,
 details jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS privacy_activity_recent ON privacy_activity(owner_id,created_at DESC,id DESC);
