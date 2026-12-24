CREATE TABLE IF NOT EXISTS playlist_approved_tracks(playlist_id uuid NOT NULL REFERENCES media_playlists(id) ON DELETE CASCADE,file_id uuid NOT NULL,PRIMARY KEY(playlist_id,file_id));
