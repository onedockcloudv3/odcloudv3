CREATE TABLE windows_drive_downloads (
  version text PRIMARY KEY,
  object_key text NOT NULL UNIQUE,
  commit_sha text NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  bytes bigint NOT NULL CHECK (bytes > 0),
  published_at timestamptz NOT NULL DEFAULT now()
);
