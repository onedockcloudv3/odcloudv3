ALTER TABLE media_playlists ADD COLUMN IF NOT EXISTS playback_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
