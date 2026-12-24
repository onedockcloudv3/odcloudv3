CREATE TABLE flow_uploads (
  version_id uuid PRIMARY KEY REFERENCES file_versions(id) ON DELETE CASCADE,
  title text NOT NULL,
  album text NOT NULL,
  artist text NOT NULL,
  media_type text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);
