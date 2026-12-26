CREATE INDEX files_drive_listing ON files (owner_id, folder_id, lower(name), id)
  WHERE deleted_at IS NULL;
CREATE INDEX file_versions_latest ON file_versions (owner_id, file_id, created_at DESC, id DESC);
CREATE INDEX storage_objects_owner ON storage_objects (owner_id);
