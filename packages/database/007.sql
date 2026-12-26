CREATE INDEX share_links_active_file ON share_links (owner_id, file_id, expires_at)
  WHERE revoked_at IS NULL;
