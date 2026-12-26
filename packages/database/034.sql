CREATE TABLE drive_backup_uploads (
  owner_id uuid NOT NULL,
  id uuid NOT NULL,
  set_id uuid NOT NULL,
  relative_path text NOT NULL,
  path_key bytea NOT NULL,
  bytes bigint NOT NULL CHECK (bytes > 0),
  content_sha256 text NOT NULL,
  hashes text[] NOT NULL,
  base_id uuid,
  object_key text NOT NULL UNIQUE,
  multipart_id text NOT NULL,
  parts jsonb NOT NULL DEFAULT '[]',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,id),
  UNIQUE(owner_id,set_id,path_key),
  FOREIGN KEY(owner_id,set_id) REFERENCES drive_backup_sets(owner_id,id)
);

CREATE INDEX drive_backup_uploads_cleanup ON drive_backup_uploads(updated_at);

CREATE TABLE drive_backup_object_parts (
  owner_id uuid NOT NULL,
  object_id uuid NOT NULL,
  hashes text[] NOT NULL,
  PRIMARY KEY(owner_id,object_id),
  FOREIGN KEY(owner_id,object_id) REFERENCES storage_objects(owner_id,id) ON DELETE CASCADE
);
