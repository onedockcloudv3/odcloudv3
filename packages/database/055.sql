CREATE TABLE IF NOT EXISTS music_embedded_artwork(owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,file_id uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,version_id uuid NOT NULL REFERENCES file_versions(id) ON DELETE CASCADE,object_key text NOT NULL,PRIMARY KEY(owner_id,file_id,version_id));
ALTER TABLE music_admin_jobs ADD COLUMN IF NOT EXISTS output_format text;
