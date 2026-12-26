CREATE TABLE drive_backup_snapshots (
  owner_id uuid NOT NULL,
  id uuid NOT NULL,
  set_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  file_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_id, id),
  FOREIGN KEY (owner_id, set_id) REFERENCES drive_backup_sets(owner_id, id) ON DELETE CASCADE
);

CREATE INDEX drive_backup_snapshots_list ON drive_backup_snapshots(owner_id, set_id, completed_at DESC, id DESC);
CREATE INDEX drive_backup_snapshot_drafts ON drive_backup_snapshots(started_at) WHERE completed_at IS NULL;
ALTER TABLE drive_backups ADD UNIQUE (owner_id, id);

CREATE TABLE drive_backup_snapshot_files (
  owner_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  path_key bytea NOT NULL,
  backup_id uuid NOT NULL,
  PRIMARY KEY (owner_id, snapshot_id, path_key),
  FOREIGN KEY (owner_id, snapshot_id) REFERENCES drive_backup_snapshots(owner_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner_id, backup_id) REFERENCES drive_backups(owner_id, id)
);

CREATE INDEX drive_backup_snapshot_files_backup ON drive_backup_snapshot_files(owner_id, backup_id);

CREATE TABLE drive_backup_snapshot_restores (
  owner_id uuid NOT NULL,
  request_id uuid NOT NULL,
  snapshot_id uuid NOT NULL,
  fingerprint text NOT NULL,
  folder_name text NOT NULL,
  file_count integer NOT NULL,
  PRIMARY KEY (owner_id, request_id),
  FOREIGN KEY (owner_id, snapshot_id) REFERENCES drive_backup_snapshots(owner_id, id) ON DELETE CASCADE
);
