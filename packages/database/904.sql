ALTER TABLE share_links ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE share_links ADD COLUMN IF NOT EXISTS download_limit integer CHECK (download_limit > 0);
ALTER TABLE share_links ADD COLUMN IF NOT EXISTS download_count bigint NOT NULL DEFAULT 0;
