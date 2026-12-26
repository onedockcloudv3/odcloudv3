CREATE TABLE vault_shield_backups (
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('manual','daily','pre-restore')),
  vault_salt bytea NOT NULL CHECK (octet_length(vault_salt) = 16),
  vault_check_iv bytea NOT NULL CHECK (octet_length(vault_check_iv) = 12),
  vault_check_ciphertext bytea NOT NULL CHECK (octet_length(vault_check_ciphertext) = 27),
  file_count integer NOT NULL CHECK (file_count BETWEEN 0 AND 500),
  total_bytes bigint NOT NULL CHECK (total_bytes BETWEEN 0 AND 104857600),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id,id)
);

CREATE INDEX vault_shield_backups_recent
  ON vault_shield_backups(owner_id,created_at DESC,id DESC);

CREATE TABLE vault_shield_backup_files (
  owner_id uuid NOT NULL,
  backup_id uuid NOT NULL,
  file_id uuid NOT NULL,
  metadata_iv bytea NOT NULL CHECK (octet_length(metadata_iv) = 12),
  metadata_ciphertext bytea NOT NULL CHECK (octet_length(metadata_ciphertext) BETWEEN 17 AND 2048),
  content_iv bytea NOT NULL CHECK (octet_length(content_iv) = 12),
  object_key text NOT NULL,
  object_bytes integer NOT NULL CHECK (object_bytes BETWEEN 16 AND 26214416),
  file_created_at timestamptz NOT NULL,
  PRIMARY KEY (owner_id,backup_id,file_id),
  UNIQUE (object_key),
  FOREIGN KEY (owner_id,backup_id)
    REFERENCES vault_shield_backups(owner_id,id) ON DELETE CASCADE
);

CREATE INDEX vault_shield_backup_files_object
  ON vault_shield_backup_files(object_key);
