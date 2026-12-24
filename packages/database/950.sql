ALTER TABLE vault_files ALTER COLUMN ciphertext DROP NOT NULL;
ALTER TABLE vault_files ADD COLUMN IF NOT EXISTS object_key text;
ALTER TABLE vault_files ADD COLUMN IF NOT EXISTS object_bytes integer;
ALTER TABLE vault_files ADD CONSTRAINT vault_storage_location CHECK ((object_key IS NULL AND object_bytes IS NULL AND ciphertext IS NOT NULL) OR (object_key IS NOT NULL AND object_bytes BETWEEN 16 AND 26214416 AND ciphertext IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS vault_object_key_unique ON vault_files(object_key) WHERE object_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS vault_object_cleanup (object_key text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
