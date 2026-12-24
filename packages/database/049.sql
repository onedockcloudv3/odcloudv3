CREATE TABLE photo_creative_projects (
 owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 id uuid NOT NULL,
 name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
 design jsonb NOT NULL CHECK (octet_length(design::text) <= 65536),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,id)
);
