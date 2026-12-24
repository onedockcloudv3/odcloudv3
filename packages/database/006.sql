CREATE INDEX files_drive_trash
  ON files (owner_id, deleted_at DESC, id) WHERE deleted_at IS NOT NULL;
