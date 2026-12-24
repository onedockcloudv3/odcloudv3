CREATE TABLE music_library_preferences (
 owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 groups jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(groups)='array'),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE music_track_metadata (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 file_id uuid NOT NULL,
 version_id uuid NOT NULL,
 tags jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(tags)='object'),
 PRIMARY KEY(owner_id,file_id,version_id)
);
CREATE TABLE music_track_plays (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 file_id uuid NOT NULL,
 play_count integer NOT NULL DEFAULT 0,
 last_played timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,file_id)
);
