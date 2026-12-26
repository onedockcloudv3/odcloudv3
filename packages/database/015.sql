CREATE TABLE photo_preferences(owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, restricted boolean NOT NULL DEFAULT false, include_root boolean NOT NULL DEFAULT false);
CREATE TABLE photo_included_folders(owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, folder_id uuid NOT NULL, PRIMARY KEY(owner_id,folder_id), FOREIGN KEY(owner_id,folder_id) REFERENCES folders(owner_id,id) ON DELETE CASCADE);
ALTER TABLE photo_albums ADD COLUMN cover_file_id uuid;
CREATE INDEX photo_album_items_file ON photo_album_items(owner_id,file_id);
