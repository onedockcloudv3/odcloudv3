ALTER TABLE music_admin_jobs ADD COLUMN IF NOT EXISTS target_ids uuid[];
ALTER TABLE music_admin_jobs ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
