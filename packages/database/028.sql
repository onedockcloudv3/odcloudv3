ALTER TABLE share_links ADD COLUMN transfer_version_id uuid;

CREATE INDEX share_links_transfer_owner ON share_links (owner_id, expires_at, id)
  WHERE transfer_version_id IS NOT NULL AND revoked_at IS NULL;
