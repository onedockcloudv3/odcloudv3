CREATE TABLE drive_backup_events (
  owner_id uuid NOT NULL,
  id uuid NOT NULL,
  set_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('success', 'failed', 'missed', 'disconnected')),
  occurred_at timestamptz NOT NULL,
  files_checked integer NOT NULL CHECK (files_checked >= 0),
  needs_attention boolean NOT NULL,
  read_at timestamptz,
  PRIMARY KEY (owner_id, id),
  FOREIGN KEY (owner_id, set_id) REFERENCES drive_backup_sets(owner_id, id) ON DELETE CASCADE
);

CREATE INDEX drive_backup_events_recent ON drive_backup_events(owner_id, occurred_at DESC, id DESC);
CREATE INDEX drive_backup_events_unread ON drive_backup_events(owner_id) WHERE needs_attention AND read_at IS NULL;
