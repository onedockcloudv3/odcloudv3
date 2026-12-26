ALTER TABLE files ADD COLUMN upload_fingerprint text
  CHECK (upload_fingerprint IS NULL OR upload_fingerprint ~ '^[0-9a-f]{64}$');
