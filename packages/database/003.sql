ALTER TABLE users
  ADD COLUMN password_hash text,
  ADD COLUMN verified_at timestamptz,
  ADD COLUMN totp_secret text,
  ADD COLUMN pending_totp_secret text,
  ADD COLUMN last_totp_step bigint NOT NULL DEFAULT -1;

CREATE UNIQUE INDEX users_email_normalized ON users (lower(email));

CREATE TABLE account_tokens (
  token_hash text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify', 'reset')),
  expires_at timestamptz NOT NULL
);
CREATE INDEX account_tokens_owner ON account_tokens (owner_id, purpose);

CREATE TABLE account_rate_limits (
  key text PRIMARY KEY,
  hits integer NOT NULL,
  expires_at timestamptz NOT NULL
);
