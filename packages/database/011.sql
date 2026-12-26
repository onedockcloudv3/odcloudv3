ALTER TABLE user_profiles
  ADD COLUMN username text CHECK (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$');
CREATE UNIQUE INDEX user_profiles_username_key ON user_profiles (username);

CREATE TABLE pending_email_changes (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
