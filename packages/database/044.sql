CREATE TABLE photo_library_details (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 file_id uuid NOT NULL,
 tags jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(tags)='array'),
 viewed_at timestamptz,
 PRIMARY KEY(owner_id,file_id)
);
CREATE INDEX photo_library_recent ON photo_library_details(owner_id,viewed_at DESC);
