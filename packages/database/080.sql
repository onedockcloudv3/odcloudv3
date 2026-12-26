ALTER TABLE media_admin_jobs ADD COLUMN IF NOT EXISTS total integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS media_admin_jobs_active ON media_admin_jobs(created_at) WHERE state IN ('queued','running');
CREATE TABLE IF NOT EXISTS media_admin_stats(
 captured_at timestamptz PRIMARY KEY DEFAULT now(),
 photos integer NOT NULL DEFAULT 0,
 photo_bytes bigint NOT NULL DEFAULT 0,
 broken integer NOT NULL DEFAULT 0,
 missing_thumbnails integer NOT NULL DEFAULT 0,
 processed_jobs integer NOT NULL DEFAULT 0,
 job_issues integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS media_admin_stats_recent ON media_admin_stats(captured_at DESC);
