CREATE TABLE IF NOT EXISTS photo_album_access (
 owner_id uuid NOT NULL,
 album_id uuid NOT NULL,
 member_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 token_hash text NOT NULL,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,album_id,member_id,token_hash),
 FOREIGN KEY(owner_id,album_id) REFERENCES photo_albums(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS photo_album_access_expiry ON photo_album_access(expires_at);
