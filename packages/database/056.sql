CREATE TABLE IF NOT EXISTS music_artwork_objects(owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, object_key text PRIMARY KEY, bytes bigint NOT NULL CHECK(bytes>=0), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS music_artwork_attempts(version_id uuid PRIMARY KEY REFERENCES file_versions(id) ON DELETE CASCADE, checked_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE music_maintenance_settings ADD COLUMN IF NOT EXISTS last_artwork_scan timestamptz;
