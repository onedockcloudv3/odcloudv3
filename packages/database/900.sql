ALTER TABLE files ADD COLUMN IF NOT EXISTS starred boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS files_owner_starred_idx ON files(owner_id, id) WHERE starred AND deleted_at IS NULL;
