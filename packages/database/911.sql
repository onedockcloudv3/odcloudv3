ALTER TABLE flow_uploads
  ADD COLUMN genre text NOT NULL DEFAULT '',
  ADD COLUMN album_artist text NOT NULL DEFAULT '',
  ADD COLUMN track text NOT NULL DEFAULT '',
  ADD COLUMN disc text NOT NULL DEFAULT '',
  ADD COLUMN release_year text NOT NULL DEFAULT '',
  ADD COLUMN manual_fields text[] NOT NULL DEFAULT '{}',
  ADD COLUMN metadata_revision integer NOT NULL DEFAULT 0;
