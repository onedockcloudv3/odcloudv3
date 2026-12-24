ALTER TABLE office_documents ADD COLUMN folder_id uuid;
ALTER TABLE office_documents ADD FOREIGN KEY(owner_id,folder_id) REFERENCES folders(owner_id,id) ON DELETE SET NULL (folder_id);
CREATE INDEX office_folder ON office_documents(owner_id,folder_id);
