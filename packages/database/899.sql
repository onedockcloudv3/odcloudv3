ALTER TABLE media_playlists ADD COLUMN IF NOT EXISTS folder_label text NOT NULL DEFAULT '', ADD COLUMN IF NOT EXISTS artwork_id uuid, ADD COLUMN IF NOT EXISTS smart_rule jsonb;
