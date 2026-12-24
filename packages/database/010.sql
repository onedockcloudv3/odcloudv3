CREATE TABLE media_playlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('audio', 'video')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  UNIQUE (owner_id, id)
);
CREATE UNIQUE INDEX media_playlists_owner_name ON media_playlists (owner_id, kind, lower(name));

CREATE TABLE media_playlist_items (
  owner_id uuid NOT NULL,
  playlist_id uuid NOT NULL,
  file_id uuid NOT NULL,
  position bigint GENERATED ALWAYS AS IDENTITY,
  PRIMARY KEY (playlist_id, file_id),
  FOREIGN KEY (owner_id, playlist_id) REFERENCES media_playlists(owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, file_id) REFERENCES files(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX media_playlist_items_order ON media_playlist_items (playlist_id, position);
