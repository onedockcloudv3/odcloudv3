-- OneDock Music Batch G — per-track lyrics and LRC timing
CREATE TABLE IF NOT EXISTS music_track_lyrics (
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_id uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  version_id uuid NOT NULL,
  lyrics text NOT NULL DEFAULT '',
  lrc text NOT NULL DEFAULT '',
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','lrc','embedded')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,file_id,version_id),
  CHECK (length(lyrics) <= 100000),
  CHECK (length(lrc) <= 100000)
);
CREATE INDEX IF NOT EXISTS music_track_lyrics_owner_updated_idx ON music_track_lyrics(owner_id,updated_at DESC);
