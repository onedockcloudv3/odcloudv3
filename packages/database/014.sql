CREATE TABLE photo_albums(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users(id), name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100), UNIQUE(owner_id,id));
CREATE UNIQUE INDEX photo_album_names ON photo_albums(owner_id,lower(name));
CREATE TABLE photo_album_items(owner_id uuid NOT NULL, album_id uuid NOT NULL, file_id uuid NOT NULL, PRIMARY KEY(owner_id,album_id,file_id), FOREIGN KEY(owner_id,album_id) REFERENCES photo_albums(owner_id,id) ON DELETE CASCADE, FOREIGN KEY(owner_id,file_id) REFERENCES files(owner_id,id) ON DELETE CASCADE);
