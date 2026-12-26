CREATE TABLE drive_backup_sets (
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  device_id uuid NOT NULL,
  device_name text NOT NULL,
  label text NOT NULL,
  last_success_at timestamptz,
  PRIMARY KEY (owner_id, id)
);

ALTER TABLE drive_backups
  ADD COLUMN device_set_id uuid,
  ADD COLUMN relative_path text,
  ADD FOREIGN KEY (owner_id, device_set_id) REFERENCES drive_backup_sets(owner_id, id);

CREATE INDEX drive_backup_latest_path
  ON drive_backups(owner_id, device_set_id, relative_path, created_at DESC, id DESC)
  WHERE device_set_id IS NOT NULL;
