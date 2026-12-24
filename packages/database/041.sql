ALTER TABLE photo_albums ADD COLUMN parent_id uuid, ADD COLUMN description text NOT NULL DEFAULT '' CHECK(length(description)<=500), ADD COLUMN pinned boolean NOT NULL DEFAULT false, ADD COLUMN display_order integer NOT NULL DEFAULT 0 CHECK(display_order BETWEEN 0 AND 9999);
ALTER TABLE photo_albums ADD CONSTRAINT photo_album_parent_owner FOREIGN KEY(owner_id,parent_id) REFERENCES photo_albums(owner_id,id), ADD CONSTRAINT photo_album_not_self CHECK(parent_id IS DISTINCT FROM id);
CREATE INDEX photo_album_parent ON photo_albums(owner_id,parent_id);
