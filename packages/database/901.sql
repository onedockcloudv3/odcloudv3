ALTER TABLE share_links ADD COLUMN IF NOT EXISTS encrypted_token text;
CREATE INDEX IF NOT EXISTS share_links_owner_active_idx ON share_links(owner_id, expires_at) WHERE revoked_at IS NULL;
