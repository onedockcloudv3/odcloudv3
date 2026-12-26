ALTER TABLE files ADD COLUMN IF NOT EXISTS last_opened_at timestamptz;
CREATE INDEX IF NOT EXISTS files_recent_open_idx ON files(owner_id,last_opened_at DESC) WHERE deleted_at IS NULL AND last_opened_at IS NOT NULL;
