CREATE TABLE vault_accounts (
  owner_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  salt bytea NOT NULL CHECK (octet_length(salt) = 16),
  check_iv bytea NOT NULL CHECK (octet_length(check_iv) = 12),
  check_ciphertext bytea NOT NULL CHECK (octet_length(check_ciphertext) = 27)
);

CREATE TABLE vault_files (
  owner_id uuid NOT NULL REFERENCES vault_accounts(owner_id) ON DELETE CASCADE,
  id uuid NOT NULL,
  metadata_iv bytea NOT NULL CHECK (octet_length(metadata_iv) = 12),
  metadata_ciphertext bytea NOT NULL CHECK (octet_length(metadata_ciphertext) BETWEEN 17 AND 2048),
  content_iv bytea NOT NULL CHECK (octet_length(content_iv) = 12),
  ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) BETWEEN 16 AND 26214416),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);
