CREATE TABLE IF NOT EXISTS drive_upload_sessions (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 id uuid NOT NULL, name text NOT NULL, folder_id uuid, bytes bigint NOT NULL,
 fingerprint text NOT NULL, object_key text NOT NULL, multipart_id text NOT NULL,
 parts jsonb NOT NULL DEFAULT '[]', updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,id)
);
CREATE INDEX IF NOT EXISTS drive_upload_sessions_expiry ON drive_upload_sessions(updated_at);
