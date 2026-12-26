CREATE TABLE photo_album_members (
 owner_id uuid NOT NULL,
 album_id uuid NOT NULL,
 member_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role text NOT NULL CHECK(role IN ('viewer','contributor')),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','rejected')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,album_id,member_id),
 FOREIGN KEY(owner_id,album_id) REFERENCES photo_albums(owner_id,id) ON DELETE CASCADE,
 CHECK(owner_id<>member_id)
);
CREATE INDEX photo_album_member_lookup ON photo_album_members(member_id,state);
CREATE TABLE photo_album_activity (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 owner_id uuid NOT NULL,
 album_id uuid NOT NULL,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 action text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(owner_id,album_id) REFERENCES photo_albums(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX photo_album_activity_lookup ON photo_album_activity(owner_id,album_id,id DESC);
