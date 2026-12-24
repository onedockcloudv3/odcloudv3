CREATE TABLE drive_backups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id),
  source_version_id uuid NOT NULL,
  object_id uuid NOT NULL,
  name text NOT NULL,
  content_sha256 text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, source_version_id),
  FOREIGN KEY (owner_id, object_id) REFERENCES storage_objects(owner_id, id)
);

CREATE INDEX drive_backups_owner_created ON drive_backups (owner_id, created_at DESC, id);
CREATE INDEX drive_backups_owner_object ON drive_backups (owner_id, object_id);
