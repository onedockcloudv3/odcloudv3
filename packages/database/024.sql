ALTER TABLE office_comments ADD COLUMN IF NOT EXISTS parent_id bigint REFERENCES office_comments(id) ON DELETE CASCADE;
CREATE TABLE IF NOT EXISTS office_comment_mentions (
 comment_id bigint NOT NULL REFERENCES office_comments(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 read_at timestamptz,
 PRIMARY KEY(comment_id,user_id)
);
CREATE INDEX IF NOT EXISTS office_mentions_user_idx ON office_comment_mentions(user_id,read_at);
