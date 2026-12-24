ALTER TABLE music_admin_jobs ADD COLUMN IF NOT EXISTS failure_count integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS music_maintenance_settings(id boolean PRIMARY KEY DEFAULT true CHECK(id), scheduled boolean NOT NULL DEFAULT false, uploads boolean NOT NULL DEFAULT false, last_scan timestamptz, last_upload_scan timestamptz);
INSERT INTO music_maintenance_settings(id) VALUES(true) ON CONFLICT DO NOTHING;
