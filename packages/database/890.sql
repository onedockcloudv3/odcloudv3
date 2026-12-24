ALTER TABLE media_playlists ADD COLUMN IF NOT EXISTS mixed_order jsonb NOT NULL DEFAULT '[]'::jsonb;
